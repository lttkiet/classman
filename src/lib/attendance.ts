import { AttendanceStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { attendanceValues } from "@/lib/validation";

export const attendanceEntrySchema = z.object({
  learnerId: z.string().min(1),
  attendance: z.enum(attendanceValues),
  noticeGiven: z.boolean().optional(),
  overrideEffect: z.enum(["CONSUME", "PRESERVE", "NONE"]).optional().nullable(),
  overrideReason: z.string().trim().max(500).optional().nullable(),
});

export const saveAttendanceSchema = z.object({
  entries: z.array(attendanceEntrySchema).min(1).max(200),
  centreCancelled: z.boolean().optional(),
});

type Entry = z.infer<typeof attendanceEntrySchema>;

const consuming: AttendanceStatus[] = ["PRESENT", "LATE", "ABSENT_WITHOUT_NOTICE", "ABSENT"];
const preserving: AttendanceStatus[] = ["ABSENT_WITH_NOTICE", "EXCUSED", "CENTRE_CANCELLED"];

export function previewEffect(attendance: AttendanceStatus, hasPackage: boolean, noticeGiven: boolean) {
  if (!hasPackage) return { code: "NO_PACKAGE", delta: 0, label: "No prepaid package — no lesson credit changes" };
  if (attendance === "NOT_MARKED") return { code: "NOT_MARKED", delta: 0, label: "Not marked yet" };
  if (attendance === "CENTRE_CANCELLED") return { code: "PRESERVED", delta: 0, label: "Centre cancelled — credit preserved" };
  if (preserving.includes(attendance)) return { code: "PRESERVED", delta: 0, label: noticeGiven ? "Absent with notice — credit preserved" : "Credit preserved" };
  if (consuming.includes(attendance)) return { code: "CONSUMED", delta: -1, label: "One lesson credit used" };
  return { code: "NO_CHANGE", delta: 0, label: "No credit change" };
}

async function findActiveEnrolment(tx: Prisma.TransactionClient, centerId: string, session: { id: string; groupId: string | null }, learnerId: string) {
  return tx.enrolment.findFirst({
    where: {
      centerId,
      learnerId,
      status: "ACTIVE",
      ...(session.groupId ? { groupId: session.groupId } : {}),
    },
    include: { tuitionPlan: true },
    orderBy: { createdAt: "desc" },
  });
}

async function applyEffect(
  tx: Prisma.TransactionClient,
  ctx: WorkspaceContext,
  participant: { id: string; learnerId: string; attendance: AttendanceStatus; noticeGiven: boolean; feeDelta: number; creditEntryId: string | null },
  session: { id: string; centerId: string; groupId: string | null; makeUpForId: string | null },
  entry: Entry,
  centreCancelled: boolean,
) {
  // Undo the previous effect before applying the new one. Restores are clamped
  // to the entry quantity so a correction can never recreate spent credit.
  if (participant.feeDelta < 0 && participant.creditEntryId) {
    const entry = await tx.creditEntry.findFirst({
      where: { id: participant.creditEntryId, centerId: ctx.center.id, learnerId: participant.learnerId },
      select: { id: true, quantity: true, remaining: true },
    });
    if (entry) {
      const restored = Math.min(entry.quantity, entry.remaining + Math.abs(participant.feeDelta));
      if (restored !== entry.remaining) {
        await tx.creditEntry.update({ where: { id: entry.id }, data: { remaining: restored } });
      }
    }
  } else if (participant.feeDelta > 0 && participant.creditEntryId) {
    const entry = await tx.creditEntry.findFirst({
      where: { id: participant.creditEntryId, centerId: ctx.center.id, learnerId: participant.learnerId },
      select: { id: true, quantity: true, remaining: true },
    });
    if (entry && entry.remaining > 0) {
      await tx.creditEntry.update({ where: { id: entry.id }, data: { remaining: entry.remaining - 1 } });
    }
  }

  const attendance = centreCancelled ? "CENTRE_CANCELLED" : entry.attendance;
  const enrolment = await findActiveEnrolment(tx, ctx.center.id, session, participant.learnerId);
  const hasPackage = enrolment?.tuitionPlan?.type === "PACKAGE";
  const base = previewEffect(attendance, hasPackage, entry.noticeGiven ?? participant.noticeGiven);
  let code = entry.overrideEffect ?? base.code;
  let delta = base.delta;
  let creditEntryId: string | null = null;

  if (entry.overrideEffect) {
    if (!entry.overrideReason?.trim()) throw new WorkspaceError("A reason is required when overriding an attendance fee effect.", 422);
    code = entry.overrideEffect === "CONSUME" ? "CONSUMED" : entry.overrideEffect === "PRESERVE" ? "PRESERVED" : "NO_CHANGE";
    delta = entry.overrideEffect === "CONSUME" ? -1 : 0;
  }
  if (attendance === "CENTRE_CANCELLED") {
    code = "PRESERVED";
    delta = 0;
  }
  if (!hasPackage) {
    code = "NO_PACKAGE";
    delta = 0;
  }

  if (hasPackage && delta < 0) {
    const now = new Date();
    const unexpired = { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
    // A linked make-up lesson consumes the credit preserved for the missed session.
    const preserved = session.makeUpForId
      ? await tx.creditEntry.findFirst({
          where: { centerId: ctx.center.id, learnerId: participant.learnerId, kind: "LESSON", sourceSessionId: session.makeUpForId, remaining: { gt: 0 }, ...unexpired },
          orderBy: { createdAt: "asc" },
        })
      : null;
    const available = preserved ?? await tx.creditEntry.findFirst({
      where: { centerId: ctx.center.id, learnerId: participant.learnerId, kind: "LESSON", remaining: { gt: 0 }, ...unexpired },
      orderBy: { createdAt: "asc" },
    });
    if (available) {
      const decremented = await tx.creditEntry.updateMany({
        where: { id: available.id, remaining: { gt: 0 } },
        data: { remaining: { decrement: 1 } },
      });
      if (decremented.count > 0) {
        creditEntryId = available.id;
      } else {
        code = "NO_CREDITS";
        delta = 0;
      }
    } else {
      code = "NO_CREDITS";
      delta = 0;
    }
  }

  const label =
    code === "CONSUMED" ? "One lesson credit used"
    : code === "PRESERVED" ? "Lesson credit preserved"
    : code === "NO_CREDITS" ? "No lesson credits remaining"
    : code === "NO_PACKAGE" ? "No prepaid package — no lesson credit change"
    : "No lesson credit change";

  const effectStatus = code;
  return { effectStatus, feeEffect: label, feeDelta: delta, creditEntryId, enrolmentId: enrolment?.id ?? null };
}

export async function saveAttendance(
  ctx: WorkspaceContext,
  sessionId: string,
  input: unknown,
  existingTx?: Prisma.TransactionClient,
) {
  const parsed = saveAttendanceSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid attendance.", 422);
  const session = await db.teachingSession.findFirst({
    where: { id: sessionId, centerId: ctx.center.id },
    include: { participants: true, covers: true },
  });
  if (!session) throw new WorkspaceError("Session not found.", 404);
  const canMark = isManager(ctx.membership.role) || session.teacherId === ctx.user.id || session.covers.some((cover) => cover.teacherId === ctx.user.id);
  if (!canMark) throw new WorkspaceError("Only the session teacher, a substitute, or a manager can mark attendance.", 403);
  if (session.status === "CANCELLED") throw new WorkspaceError("This session is cancelled.", 409);

  if (session.completedAt) {
    const anyReason = parsed.data.entries.some((entry) => entry.overrideReason?.trim());
    if (!anyReason) throw new WorkspaceError("Completed sessions can only be corrected with a reason.", 422);
  }

  const run = async (tx: Prisma.TransactionClient) => {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${sessionId}`);
    const lockedLearnerIds = [...new Set(parsed.data.entries.map((entry) => entry.learnerId))].sort();
    for (const learnerId of lockedLearnerIds) {
      await advisoryXactLock(tx, `credits:learner:${ctx.center.id}:${learnerId}`);
    }

    const freshSession = await tx.teachingSession.findFirst({
      where: { id: sessionId, centerId: ctx.center.id },
      include: { participants: true },
    });
    if (!freshSession) throw new WorkspaceError("Session not found.", 404);
    if (freshSession.status === "CANCELLED") throw new WorkspaceError("This session is cancelled.", 409);
    if (freshSession.completedAt && !parsed.data.entries.some((entry) => entry.overrideReason?.trim())) {
      throw new WorkspaceError("Completed sessions can only be corrected with a reason.", 422);
    }

    const saved = [];
    for (const entry of parsed.data.entries) {
      const participant = freshSession.participants.find((item) => item.learnerId === entry.learnerId);
      if (!participant) throw new WorkspaceError("A student in the attendance list is not part of this session.", 422);
      const before = {
        attendance: participant.attendance,
        feeEffect: participant.feeEffect,
        feeDelta: participant.feeDelta,
      };
      const effect = await applyEffect(tx, ctx, participant, freshSession, entry, parsed.data.centreCancelled ?? false);
      const updated = await tx.sessionParticipant.update({
        where: { id: participant.id },
        data: {
          attendance: parsed.data.centreCancelled ? "CENTRE_CANCELLED" : entry.attendance,
          noticeGiven: entry.noticeGiven ?? participant.noticeGiven,
          overrideReason: entry.overrideReason ?? null,
          markedById: ctx.user.id,
          markedAt: new Date(),
          effectStatus: effect.effectStatus,
          feeEffect: effect.feeEffect,
          feeDelta: effect.feeDelta,
          creditEntryId: effect.creditEntryId,
          enrolmentId: effect.enrolmentId,
        },
        include: { learner: { select: { id: true, name: true } } },
      });
      saved.push(updated);
      await recordAudit({
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "SessionParticipant",
        entityId: participant.id,
        action: "attendance.saved",
        reason: entry.overrideReason ?? null,
        before,
        after: { attendance: updated.attendance, feeEffect: updated.feeEffect, feeDelta: updated.feeDelta },
      }, tx);
    }
    if (freshSession.completedAt) {
      // Corrections on a completed session keep it completed; reopening would
      // silently contradict the recorded completion.
      await recordAudit({
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "TeachingSession",
        entityId: freshSession.id,
        action: "session.attendance_corrected",
        after: { completedAt: freshSession.completedAt, entries: parsed.data.entries.length },
      }, tx);
    }
    return saved;
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export async function attendancePreview(ctx: WorkspaceContext, sessionId: string) {
  const session = await db.teachingSession.findFirst({
    where: { id: sessionId, centerId: ctx.center.id },
    include: {
      covers: true,
      participants: {
        include: {
          learner: {
            include: {
              enrolments: { where: { status: "ACTIVE" }, include: { tuitionPlan: true } },
              creditEntries: {
                where: {
                  kind: "LESSON",
                  remaining: { gt: 0 },
                  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                },
                select: { remaining: true },
              },
            },
          },
        },
      },
    },
  });
  if (!session) throw new WorkspaceError("Session not found.", 404);
  const canMark = isManager(ctx.membership.role) || session.teacherId === ctx.user.id || session.covers.some((cover) => cover.teacherId === ctx.user.id);
  if (!canMark) throw new WorkspaceError("Only the session teacher, a substitute, or a manager can view attendance.", 403);
  return session.participants.map((participant) => {
    const enrolment = participant.learner.enrolments.find((item) => !session.groupId || item.groupId === session.groupId) ?? participant.learner.enrolments[0];
    const hasPackage = enrolment?.tuitionPlan?.type === "PACKAGE";
    const preview = previewEffect(participant.attendance, hasPackage, participant.noticeGiven);
    return {
      learnerId: participant.learnerId,
      name: participant.learner.name,
      attendance: participant.attendance,
      savedEffect: participant.feeEffect,
      hasPackage,
      remainingCredits: participant.learner.creditEntries.reduce((sum, entry) => sum + entry.remaining, 0),
      preview,
    };
  });
}
