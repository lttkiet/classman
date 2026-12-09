import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";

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
      where: { centerId: ctx.center.id, learnerId: { in: learnerIds }, remaining: { gt: 0 } },
      orderBy: { createdAt: "asc" },
    }),
    db.enrolment.findMany({
      where: { centerId: ctx.center.id, learnerId: { in: learnerIds }, status: "ACTIVE" },
      include: { tuitionPlan: true },
    }),
  ]);
  return { ...session, canEdit, isManager: manager, notes, progress, assignments, credits, enrolments };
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
    if (rosterChanged) {
      if (removals.length) await tx.sessionParticipant.deleteMany({ where: { sessionId: id, learnerId: { in: removals } } });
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
      await tx.sessionParticipant.updateMany({
        where: { sessionId: id },
        data: { attendance: "CENTRE_CANCELLED", markedById: ctx.user.id, markedAt: new Date(), effectStatus: "PRESERVED", feeEffect: "Centre cancelled — credit preserved", feeDelta: 0 },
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
  await db.teachingSession.delete({ where: { id } });
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "TeachingSession", entityId: id, action: "session.deleted", before: { title: session.title, startsAt: session.startsAt } });
}

export async function assignCover(ctx: WorkspaceContext, sessionId: string, teacherId: string) {
  const { session, canEdit } = await requireSessionAccess(ctx, sessionId);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can assign cover.", 403);
  const member = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId: teacherId, role: "TEACHER" } });
  if (!member) throw new WorkspaceError("Choose a teacher from this workspace.", 422);
  if (teacherId === session.teacherId) throw new WorkspaceError("Choose a different teacher for cover.", 422);
  const cover = await db.sessionCover.upsert({
    where: { sessionId_teacherId: { sessionId, teacherId } },
    create: { centerId: ctx.center.id, sessionId, teacherId, grantedById: ctx.user.id },
    update: { grantedById: ctx.user.id },
    include: { teacher: { select: { id: true, name: true } } },
  });
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "SessionCover", entityId: cover.id, action: "cover.granted", after: { sessionId, teacherId } });
  return cover;
}

export async function removeCover(ctx: WorkspaceContext, sessionId: string, teacherId: string) {
  const { canEdit } = await requireSessionAccess(ctx, sessionId);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can remove cover.", 403);
  await db.sessionCover.deleteMany({ where: { sessionId, teacherId } });
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "TeachingSession", entityId: sessionId, action: "cover.removed", after: { teacherId } });
}

export async function markComplete(ctx: WorkspaceContext, sessionId: string) {
  const { canEdit } = await requireSessionAccess(ctx, sessionId);
  if (!canEdit) throw new WorkspaceError("Only the responsible teacher or a manager can complete this session.", 403);
  const session = await db.teachingSession.update({ where: { id: sessionId }, data: { status: "COMPLETED", completedAt: new Date() } });
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "TeachingSession", entityId: sessionId, action: "session.completed" });
  return session;
}
