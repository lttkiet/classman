import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { canTransitionSession } from "@/lib/scope-rules";

export const sessionUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  startsAt: z.iso.datetime().optional(),
  endsAt: z.iso.datetime().optional(),
  location: z.string().trim().max(160).optional().nullable(),
  groupId: z.string().optional().nullable(),
  teacherId: z.string().optional(),
  status: z.enum(["SCHEDULED", "COMPLETED", "CANCELLED"]).optional(),
  learnerIds: z.array(z.string().min(1)).max(200).optional(),
  confirmRoster: z.boolean().optional(),
  reason: z.string().trim().max(500).optional().nullable(),
  makeUpForId: z.string().optional().nullable(),
});

export async function requireSessionAccess(ctx: WorkspaceContext, id: string) {
  const session = await db.teachingSession.findFirst({
    where: { id, centerId: ctx.center.id },
    include: {
      participants: { include: { learner: { select: { id: true, name: true, level: true } } } },
      covers: { include: { teacher: { select: { id: true, name: true } } } },
      group: { select: { id: true, name: true, subject: true, mainTeacherId: true } },
      teacher: { select: { id: true, name: true } },
      materials: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!session) throw new WorkspaceError("Session not found.", 404);
  const manager = isManager(ctx.membership.role);
  const allowed = manager || session.teacherId === ctx.user.id || session.covers.some((cover) => cover.teacherId === ctx.user.id);
  if (!allowed) throw new WorkspaceError("Only the responsible teacher, a substitute, or a manager can open this session.", 403);
  return { session, manager, canEdit: manager || session.teacherId === ctx.user.id };
}

export async function getSessionDetail(ctx: WorkspaceContext, id: string) {
  const { session, manager, canEdit } = await requireSessionAccess(ctx, id);
  const learnerIds = session.participants.map((participant) => participant.learnerId);
  const [notes, progress, assignments, credits, enrolments] = await Promise.all([
    db.lessonNote.findMany({
      where: { centerId: ctx.center.id, sessionId: id, ...(manager ? {} : { OR: [{ teacherId: ctx.user.id }, { visibility: "SHARED" }] }) },
      include: { teacher: { select: { id: true, name: true } }, learner: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.progressUpdate.findMany({
      where: { centerId: ctx.center.id, sessionId: id, ...(manager ? {} : { OR: [{ teacherId: ctx.user.id }, { visibility: "SHARED" }] }) },
      include: { teacher: { select: { id: true, name: true } }, learner: { select: { id: true, name: true } } },
      orderBy: { recordedAt: "desc" },
    }),
    db.assignmentTarget.findMany({
      where: { learnerId: { in: learnerIds }, assignment: { centerId: ctx.center.id } },
      include: { assignment: true, learner: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.creditEntry.findMany({
      where: {
        centerId: ctx.center.id,
        learnerId: { in: learnerIds },
        remaining: { gt: 0 },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: "asc" },
    }),
    db.enrolment.findMany({
      where: { centerId: ctx.center.id, learnerId: { in: learnerIds }, status: "ACTIVE" },
      include: { tuitionPlan: true },
    }),
  ]);
  return { ...session, canEdit, isManager: manager, notes, progress, assignments, credits, enrolments };
}

async function refundParticipantCredits(
  tx: Prisma.TransactionClient,
  participants: Array<{ feeDelta: number; creditEntryId: string | null }>,
) {
  for (const participant of participants) {
    if (participant.feeDelta < 0 && participant.creditEntryId) {
      await tx.creditEntry.update({
        where: { id: participant.creditEntryId },
        data: { remaining: { increment: Math.abs(participant.feeDelta) } },
      });
    }
  }
}

type CancelableSession = {
  id: string;
  participants: Array<{ feeDelta: number; creditEntryId: string | null }>;
};

/**
 * Cancel scheduled sessions with the same side effects everywhere: return any
 * consumed lesson credits, mark participants as centre-cancelled, and keep the
 * fee effect visibly preserved. Callers own the surrounding audit entry.
 */
export async function cancelScheduledSessions(
  tx: Prisma.TransactionClient,
  ctx: WorkspaceContext,
  sessions: CancelableSession[],
  reason: string,
) {
  if (!sessions.length) return [] as string[];
  const sessionIds = [...new Set(sessions.map((session) => session.id))].sort();
  for (const sessionId of sessionIds) {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${sessionId}`);
  }
  for (const session of sessions) {
    await refundParticipantCredits(tx, session.participants);
  }
  const now = new Date();
  await tx.teachingSession.updateMany({
    where: { id: { in: sessionIds }, centerId: ctx.center.id, status: "SCHEDULED" },
    data: {
      status: "CANCELLED",
      cancelledAt: now,
      cancelledById: ctx.user.id,
      cancelledReason: reason,
    },
  });
  await tx.sessionParticipant.updateMany({
    where: { sessionId: { in: sessionIds } },
    data: {
      attendance: "CENTRE_CANCELLED",
      markedById: ctx.user.id,
      markedAt: now,
      effectStatus: "PRESERVED",
      feeEffect: "Centre cancelled — credit preserved",
      feeDelta: 0,
      creditEntryId: null,
    },
  });
  return sessionIds;
}

export async function updateSession(ctx: WorkspaceContext, id: string, input: unknown) {
  const { session, manager, canEdit } = await requireSessionAccess(ctx, id);
  if (!canEdit) throw new WorkspaceError("A substitute cannot change this session.", 403);
  const parsed = sessionUpdateSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid session.", 422);
  const data = parsed.data;
  const startsAt = data.startsAt ? new Date(data.startsAt) : session.startsAt;
  const endsAt = data.endsAt ? new Date(data.endsAt) : session.endsAt;
  const teacherId = manager && data.teacherId ? data.teacherId : session.teacherId;
  if (endsAt <= startsAt) throw new WorkspaceError("End time must be after the start time.", 422);
  if (data.status && !canTransitionSession(session.status, data.status)) {
    throw new WorkspaceError("This session has already been completed or cancelled and cannot change state.", 409);
  }
  if (manager && data.teacherId) {
    const member = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId: data.teacherId } });
    if (!member) throw new WorkspaceError("Choose a teacher from this workspace.", 422);
  }
  const overlap = await db.teachingSession.count({
    where: { centerId: ctx.center.id, id: { not: id }, teacherId, status: { not: "CANCELLED" }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
  });
  if (overlap > 0) throw new WorkspaceError("This teacher already has an overlapping session.", 409);
  if (data.groupId) {
    const group = await db.teachingGroup.findFirst({ where: { id: data.groupId, centerId: ctx.center.id } });
    if (!group) throw new WorkspaceError("Class not found.", 404);
  }
  if (data.makeUpForId) {
    if (data.makeUpForId === id) throw new WorkspaceError("A session cannot be a make-up for itself.", 422);
    const missed = await db.teachingSession.findFirst({
      where: { id: data.makeUpForId, centerId: ctx.center.id },
      select: { id: true },
    });
    if (!missed) throw new WorkspaceError("Referenced missed session not found in this center.", 404);
  }

  const rosterChanged = data.learnerIds !== undefined;
  let additions: string[] = [];
  let removals: string[] = [];
  if (rosterChanged) {
    const saved = session.participants.some((participant) => participant.attendance !== "NOT_MARKED" || participant.markedAt);
    if (saved && !data.confirmRoster) throw new WorkspaceError("Attendance has been saved. Confirm the roster change before continuing.", 409);
    const currentIds = session.participants.map((participant) => participant.learnerId);
    additions = data.learnerIds!.filter((learnerId) => !currentIds.includes(learnerId));
    removals = currentIds.filter((learnerId) => !data.learnerIds!.includes(learnerId));
    const removable = session.participants.filter((participant) => removals.includes(participant.learnerId));
    if (!manager && removable.some((participant) => participant.feeDelta !== 0)) {
      throw new WorkspaceError("A manager must review removing a student whose fee effect has been applied.", 403);
    }
    for (const learnerId of additions) {
      const learner = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id } });
      if (!learner) throw new WorkspaceError("One of the selected students is not in this workspace.", 404);
    }
  }

  return db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${id}`);
    const fresh = await tx.teachingSession.findUnique({
      where: { id },
      select: {
        status: true,
        participants: { select: { learnerId: true, feeDelta: true, creditEntryId: true } },
      },
    });
    if (!fresh) throw new WorkspaceError("Session not found.", 404);
    if (data.status && !canTransitionSession(fresh.status, data.status)) {
      throw new WorkspaceError("This session has already been completed or cancelled and cannot change state.", 409);
    }
    if (rosterChanged) {
      if (removals.length) {
        await refundParticipantCredits(
          tx,
          fresh.participants.filter((participant) => removals.includes(participant.learnerId)),
        );
        await tx.sessionParticipant.deleteMany({ where: { sessionId: id, learnerId: { in: removals } } });
      }
      for (const learnerId of additions) {
        await tx.sessionParticipant.create({ data: { centerId: ctx.center.id, sessionId: id, learnerId } });
      }
    }
    const update: Prisma.TeachingSessionUpdateInput = {
      title: data.title,
      startsAt: data.startsAt ? startsAt : undefined,
      endsAt: data.endsAt ? endsAt : undefined,
      location: data.location === undefined ? undefined : data.location || null,
      group: data.groupId === undefined ? undefined : data.groupId ? { connect: { id: data.groupId } } : { disconnect: true },
      teacher: manager && data.teacherId ? { connect: { id: data.teacherId } } : undefined,
      makeUpFor: data.makeUpForId === undefined ? undefined : data.makeUpForId ? { connect: { id: data.makeUpForId } } : { disconnect: true },
    };
    if (data.status) {
      update.status = data.status;
      if (data.status === "COMPLETED") update.completedAt = new Date();
      if (data.status === "SCHEDULED") { update.completedAt = null; update.cancelledAt = null; update.cancelledBy = { disconnect: true }; update.cancelledReason = null; }
      if (data.status === "CANCELLED") {
        if (!data.reason?.trim()) throw new WorkspaceError("Add a reason for cancelling this session.", 422);
        update.cancelledAt = new Date();
        update.cancelledBy = { connect: { id: ctx.user.id } };
        update.cancelledReason = data.reason.trim();
      }
    }
    const updated = await tx.teachingSession.update({ where: { id }, data: update });
    if (data.status === "CANCELLED") {
      await refundParticipantCredits(
        tx,
        fresh.participants.filter((participant) => !removals.includes(participant.learnerId)),
      );
      await tx.sessionParticipant.updateMany({
        where: { sessionId: id },
        data: {
          attendance: "CENTRE_CANCELLED",
          markedById: ctx.user.id,
          markedAt: new Date(),
          effectStatus: "PRESERVED",
          feeEffect: "Centre cancelled — credit preserved",
          feeDelta: 0,
          creditEntryId: null,
        },
      });
    }
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TeachingSession",
      entityId: id,
      action: data.status === "CANCELLED" ? "session.cancelled" : data.status === "COMPLETED" ? "session.completed" : "session.updated",
      reason: data.reason ?? null,
      before: { startsAt: session.startsAt, endsAt: session.endsAt, status: session.status, participants: session.participants.length },
      after: { startsAt: updated.startsAt, endsAt: updated.endsAt, status: updated.status, additions, removals },
    }, tx);
    return updated;
  });
}

export async function deleteSession(ctx: WorkspaceContext, id: string) {
  const { session, canEdit } = await requireSessionAccess(ctx, id);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can delete this session.", 403);
  await db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${id}`);
    const participants = await tx.sessionParticipant.findMany({
      where: { sessionId: id },
      select: { feeDelta: true, creditEntryId: true },
    });
    await refundParticipantCredits(tx, participants);
    await tx.teachingSession.delete({ where: { id } });
    await recordAudit(
      {
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "TeachingSession",
        entityId: id,
        action: "session.deleted",
        before: { title: session.title, startsAt: session.startsAt },
      },
      tx,
    );
  });
}

export async function assignCover(ctx: WorkspaceContext, sessionId: string, teacherId: string) {
  const { session, canEdit } = await requireSessionAccess(ctx, sessionId);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can assign cover.", 403);
  if (session.status !== "SCHEDULED") {
    throw new WorkspaceError("Cover can only be assigned to a scheduled session.", 409);
  }
  const member = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId: teacherId, role: "TEACHER" } });
  if (!member) throw new WorkspaceError("Choose a teacher from this workspace.", 422);
  if (teacherId === session.teacherId) throw new WorkspaceError("Choose a different teacher for cover.", 422);

  return db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${sessionId}`);
    const fresh = await tx.teachingSession.findUnique({ where: { id: sessionId }, select: { status: true } });
    if (!fresh) throw new WorkspaceError("Session not found.", 404);
    if (fresh.status !== "SCHEDULED") {
      throw new WorkspaceError("Cover can only be assigned to a scheduled session.", 409);
    }
    const existing = await tx.sessionCover.findUnique({
      where: { sessionId_teacherId: { sessionId, teacherId } },
      include: { teacher: { select: { id: true, name: true } } },
    });
    if (existing) return existing;
    const cover = await tx.sessionCover.create({
      data: { centerId: ctx.center.id, sessionId, teacherId, grantedById: ctx.user.id },
      include: { teacher: { select: { id: true, name: true } } },
    });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "SessionCover", entityId: cover.id, action: "cover.granted", after: { sessionId, teacherId } }, tx);
    return cover;
  });
}

export async function removeCover(ctx: WorkspaceContext, sessionId: string, teacherId: string) {
  const { session, canEdit } = await requireSessionAccess(ctx, sessionId);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can remove cover.", 403);
  if (session.status !== "SCHEDULED") {
    throw new WorkspaceError("Cover can only be changed on a scheduled session.", 409);
  }
  await db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${sessionId}`);
    await tx.sessionCover.deleteMany({ where: { sessionId, teacherId } });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "TeachingSession", entityId: sessionId, action: "cover.removed", after: { teacherId } }, tx);
  });
}

export async function markComplete(ctx: WorkspaceContext, sessionId: string) {
  const { session, canEdit } = await requireSessionAccess(ctx, sessionId);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can complete this session.", 403);
  if (!canTransitionSession(session.status, "COMPLETED")) {
    throw new WorkspaceError("This session has already been cancelled and cannot be completed.", 409);
  }
  // Completion is idempotent: repeated POSTs return the same finished session
  // without writing a second audit entry.
  if (session.status === "COMPLETED") return session;

  return db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `session:${ctx.center.id}:${sessionId}`);
    const fresh = await tx.teachingSession.findUnique({ where: { id: sessionId } });
    if (!fresh) throw new WorkspaceError("Session not found.", 404);
    if (!canTransitionSession(fresh.status, "COMPLETED")) {
      throw new WorkspaceError("This session has already been cancelled and cannot be completed.", 409);
    }
    if (fresh.status === "COMPLETED") return fresh;
    const updated = await tx.teachingSession.update({
      where: { id: sessionId },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "TeachingSession", entityId: sessionId, action: "session.completed" }, tx);
    return updated;
  });
}

export const bulkCancelSchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  reason: z.string().trim().min(1, "Add a reason for cancelling these sessions.").max(500),
  groupId: z.string().optional().nullable(),
  teacherId: z.string().optional().nullable(),
});

export async function bulkCancelSessions(
  ctx: WorkspaceContext,
  input: unknown,
  existingTx?: Prisma.TransactionClient,
) {
  const parsed = bulkCancelSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid bulk cancellation request.", 422);
  const from = new Date(parsed.data.from);
  const to = new Date(parsed.data.to);
  if (to <= from) throw new WorkspaceError("End of range must be after start of range.", 422);
  if (to.getTime() - from.getTime() > 90 * 86400000) {
    throw new WorkspaceError("Bulk cancellation range cannot exceed 90 days.", 422);
  }
  const manager = isManager(ctx.membership.role);
  if (!manager && parsed.data.teacherId && parsed.data.teacherId !== ctx.user.id) {
    throw new WorkspaceError("Teachers can only bulk-cancel their own sessions.", 403);
  }

  const run = async (tx: Prisma.TransactionClient) => {
    await advisoryXactLock(tx, `sessions:bulk-cancel:${ctx.center.id}`);
    const sessions = await tx.teachingSession.findMany({
      where: {
        centerId: ctx.center.id,
        status: "SCHEDULED",
        startsAt: { gte: from, lte: to },
        ...(parsed.data.groupId ? { groupId: parsed.data.groupId } : {}),
        ...(manager
          ? (parsed.data.teacherId ? { teacherId: parsed.data.teacherId } : {})
          : { teacherId: ctx.user.id }),
      },
      include: {
        participants: { select: { feeDelta: true, creditEntryId: true } },
      },
    });
    if (!sessions.length) return { cancelledCount: 0, sessionIds: [] as string[] };

    const sessionIds = await cancelScheduledSessions(tx, ctx, sessions, parsed.data.reason.trim());
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TeachingSession",
      entityId: ctx.center.id,
      action: "session.bulk_cancelled",
      reason: parsed.data.reason.trim(),
      after: { count: sessionIds.length, from, to, sessionIds },
    }, tx);
    return { cancelledCount: sessionIds.length, sessionIds };
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}
