import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";

export const createTransferSchema = z.object({
  scope: z.enum(["CLASS", "ENROLMENT"]).default("CLASS"),
  groupId: z.string().min(1).optional().nullable(),
  enrolmentId: z.string().min(1).optional().nullable(),
  learnerId: z.string().min(1).optional().nullable(),
  targetTeacherId: z.string().min(1),
  message: z.string().trim().max(500).optional(),
  direct: z.boolean().optional(),
}).refine((input) => (input.scope === "CLASS" ? Boolean(input.groupId) : Boolean(input.enrolmentId)), {
  message: "Choose a class or enrolment to transfer.",
});

export const respondTransferSchema = z.object({
  action: z.enum(["accept", "decline", "cancel"]),
  responseMessage: z.string().trim().max(500).optional(),
});

const transferInclude = {
  learner: { select: { id: true, name: true, level: true } },
  group: { select: { id: true, name: true, subject: true } },
  enrolment: {
    select: {
      id: true,
      subject: true,
      learner: { select: { id: true, name: true } },
      group: { select: { id: true, name: true } },
      teacher: { select: { id: true, name: true } },
    },
  },
  requester: { select: { id: true, name: true } },
  targetTeacher: { select: { id: true, name: true } },
} as const;

export async function listTransfers(ctx: WorkspaceContext) {
  const manager = isManager(ctx.membership.role);
  const where = manager
    ? { centerId: ctx.center.id }
    : { centerId: ctx.center.id, OR: [{ requesterId: ctx.user.id }, { targetTeacherId: ctx.user.id }] };
  const [requests, classes, enrolments, teachers] = await Promise.all([
    db.transferRequest.findMany({ where, include: transferInclude, orderBy: { createdAt: "desc" } }),
    db.teachingGroup.findMany({
      where: { centerId: ctx.center.id, status: "ACTIVE", ...(manager ? {} : { mainTeacherId: ctx.user.id }), transferRequests: { none: { status: "PENDING" } } },
      select: { id: true, name: true, subject: true, _count: { select: { enrolments: { where: { status: "ACTIVE" } } } } },
      orderBy: { name: "asc" },
    }),
    db.enrolment.findMany({
      where: {
        centerId: ctx.center.id,
        status: "ACTIVE",
        ...(manager ? {} : { OR: [{ teacherId: ctx.user.id }, { group: { mainTeacherId: ctx.user.id } }] }),
        transferRequests: { none: { status: "PENDING" } },
      },
      select: {
        id: true, subject: true, groupId: true,
        learner: { select: { id: true, name: true } },
        group: { select: { id: true, name: true } },
        teacher: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.membership.findMany({
      where: { centerId: ctx.center.id, role: "TEACHER", ...(manager ? {} : { userId: { not: ctx.user.id } }) },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return { requests, classes, enrolments, teachers: teachers.map(({ user }) => user) };
}

async function applyTransfer(tx: Prisma.TransactionClient, request: { centerId: string; groupId: string | null; enrolmentId: string | null; targetTeacherId: string }) {
  // A class enrolment transfer carries both groupId and enrolmentId; only the
  // enrolment's teacher changes, not the whole class.
  if (request.groupId && !request.enrolmentId) {
    const group = await tx.teachingGroup.findFirst({
      where: { id: request.groupId, centerId: request.centerId },
      select: { id: true, mainTeacherId: true },
    });
    if (!group) throw new WorkspaceError("Class not found.", 404);
    const sessions = await tx.teachingSession.findMany({
      where: { centerId: request.centerId, groupId: request.groupId, status: "SCHEDULED", startsAt: { gt: new Date() } },
      select: { id: true, startsAt: true, endsAt: true },
    });
    const sessionIds = sessions.map((session) => session.id);
    for (const session of sessions) {
      const overlap = await tx.teachingSession.count({
        where: {
          centerId: request.centerId,
          teacherId: request.targetTeacherId,
          status: { not: "CANCELLED" },
          id: { notIn: sessionIds },
          startsAt: { lt: session.endsAt },
          endsAt: { gt: session.startsAt },
        },
      });
      if (overlap > 0) {
        throw new WorkspaceError("The receiving teacher already has an overlapping session.", 409);
      }
    }
    await tx.teachingGroup.update({ where: { id: request.groupId }, data: { mainTeacherId: request.targetTeacherId } });
    if (sessions.length) {
      await tx.teachingSession.updateMany({
        where: { id: { in: sessionIds } },
        data: { teacherId: request.targetTeacherId },
      });
    }
    // Keep the legacy per-learner teacher pointer in step for class members
    // whose controller was the outgoing main teacher.
    if (group.mainTeacherId && group.mainTeacherId !== request.targetTeacherId) {
      await tx.learner.updateMany({
        where: {
          centerId: request.centerId,
          assignedTeacherId: group.mainTeacherId,
          OR: [
            { groupLinks: { some: { groupId: request.groupId } } },
            { enrolments: { some: { groupId: request.groupId, status: "ACTIVE" } } },
          ],
        },
        data: { assignedTeacherId: request.targetTeacherId },
      });
    }
  }
  if (request.enrolmentId) {
    const current = await tx.enrolment.findFirst({
      where: { id: request.enrolmentId, centerId: request.centerId },
      select: { id: true, learnerId: true, groupId: true },
    });
    if (!current) throw new WorkspaceError("Enrolment not found.", 404);
    if (!current.groupId) {
      const now = new Date();
      const sessions = await tx.teachingSession.findMany({
        where: { centerId: request.centerId, learnerId: current.learnerId, status: "SCHEDULED", startsAt: { gt: now } },
        select: { id: true, startsAt: true, endsAt: true },
      });
      const sessionIds = sessions.map((session) => session.id);
      for (const session of sessions) {
        const overlap = await tx.teachingSession.count({
          where: {
            centerId: request.centerId,
            teacherId: request.targetTeacherId,
            status: { not: "CANCELLED" },
            id: { notIn: sessionIds },
            startsAt: { lt: session.endsAt },
            endsAt: { gt: session.startsAt },
          },
        });
        if (overlap > 0) {
          throw new WorkspaceError("The receiving teacher already has an overlapping session.", 409);
        }
      }
      if (sessionIds.length) {
        await tx.teachingSession.updateMany({
          where: { id: { in: sessionIds } },
          data: { teacherId: request.targetTeacherId },
        });
      }
    }
    const enrolment = await tx.enrolment.update({ where: { id: request.enrolmentId }, data: { teacherId: request.targetTeacherId } });
    if (!enrolment.groupId) {
      await tx.learner.update({ where: { id: enrolment.learnerId }, data: { assignedTeacherId: request.targetTeacherId } });
    }
  }
}

export async function createTransfer(ctx: WorkspaceContext, input: z.infer<typeof createTransferSchema>) {
  const target = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId: input.targetTeacherId, role: "TEACHER" } });
  if (!target || input.targetTeacherId === ctx.user.id) throw new WorkspaceError("Choose another teacher from your workspace.", 422);

  let learnerId: string | null = input.learnerId ?? null;
  let groupId: string | null = null;
  let enrolmentId: string | null = null;

  if (input.scope === "CLASS") {
    const group = await db.teachingGroup.findFirst({ where: { id: input.groupId!, centerId: ctx.center.id, status: "ACTIVE" } });
    if (!group) throw new WorkspaceError("Class not found.", 404);
    if (!isManager(ctx.membership.role) && group.mainTeacherId !== ctx.user.id) throw new WorkspaceError("Only the class main teacher can request this transfer.", 403);
    groupId = group.id;
    const firstEnrolment = await db.enrolment.findFirst({ where: { groupId: group.id, status: "ACTIVE" }, select: { learnerId: true } });
    learnerId = learnerId ?? firstEnrolment?.learnerId ?? null;
  } else {
    const enrolment = await db.enrolment.findFirst({
      where: { id: input.enrolmentId!, centerId: ctx.center.id, status: "ACTIVE" },
      include: { group: { select: { mainTeacherId: true } } },
    });
    if (!enrolment) throw new WorkspaceError("Enrolment not found.", 404);
    const owns = isManager(ctx.membership.role) || enrolment.teacherId === ctx.user.id || enrolment.group?.mainTeacherId === ctx.user.id;
    if (!owns) throw new WorkspaceError("You do not manage this enrolment.", 403);
    enrolmentId = enrolment.id;
    learnerId = enrolment.learnerId;
    groupId = enrolment.groupId;
  }

  // Enrolment requests keep a groupId for display, but their uniqueness and
  // lock scope must be the individual enrolment.
  const lockKey = enrolmentId ? `enrolment:${enrolmentId}` : `class:${groupId}`;
  return db.$transaction(async (tx) => {
    await advisoryXactLock(tx, lockKey);
    const pending = await tx.transferRequest.findFirst({
      where: { centerId: ctx.center.id, status: "PENDING", ...(enrolmentId ? { enrolmentId } : { groupId }) },
    });
    if (pending) throw new WorkspaceError("This class or enrolment already has a pending transfer.", 409);

    const direct = Boolean(input.direct) && isManager(ctx.membership.role);
    const request = await tx.transferRequest.create({
      data: {
        centerId: ctx.center.id,
        learnerId,
        groupId,
        enrolmentId,
        requesterId: ctx.user.id,
        targetTeacherId: input.targetTeacherId,
        status: direct ? "ACCEPTED" : "PENDING",
        respondedAt: direct ? new Date() : null,
        message: input.message || null,
      },
      include: transferInclude,
    });
    if (direct) await applyTransfer(tx, request);
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TransferRequest",
      entityId: request.id,
      action: direct ? "transfer.completed" : "transfer.requested",
      after: { scope: input.scope, groupId, enrolmentId, targetTeacherId: input.targetTeacherId },
    }, tx);
    return tx.transferRequest.findFirst({ where: { id: request.id }, include: transferInclude });
  });
}

export async function respondToTransfer(ctx: WorkspaceContext, id: string, input: z.infer<typeof respondTransferSchema>) {
  const request = await db.transferRequest.findFirst({ where: { id, centerId: ctx.center.id } });
  if (!request) throw new WorkspaceError("Transfer request not found.", 404);
  if (request.status !== "PENDING") throw new WorkspaceError("This request is no longer pending.", 409);
  const now = new Date();

  if (input.action === "cancel") {
    if (request.requesterId !== ctx.user.id) throw new WorkspaceError("Only the requesting teacher can cancel this request.", 403);
    const result = await db.transferRequest.updateMany({
      where: { id, status: "PENDING", requesterId: ctx.user.id },
      data: { status: "CANCELLED", respondedAt: now, responseMessage: input.responseMessage || null },
    });
    if (!result.count) throw new WorkspaceError("This request is no longer pending.", 409);
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TransferRequest",
      entityId: id,
      action: "transfer.cancelled",
      reason: input.responseMessage || null,
      before: { status: "PENDING" },
      after: { status: "CANCELLED", targetTeacherId: request.targetTeacherId },
    });
  } else {
    if (request.targetTeacherId !== ctx.user.id) throw new WorkspaceError("Only the receiving teacher can respond to this request.", 403);
    if (input.action === "accept") {
      const lockKey = request.enrolmentId ? `enrolment:${request.enrolmentId}` : `class:${request.groupId}`;
      await db.$transaction(async (tx) => {
        await advisoryXactLock(tx, lockKey);
        const fresh = await tx.transferRequest.findFirst({ where: { id, centerId: ctx.center.id } });
        if (!fresh || fresh.status !== "PENDING") throw new WorkspaceError("This request is no longer pending.", 409);
        // Managers may initiate transfers they do not personally own. Their
        // request stays valid even though the requester is not the class teacher.
        const requester = await tx.membership.findFirst({
          where: { centerId: ctx.center.id, userId: request.requesterId },
          select: { role: true },
        });
        const requesterIsManager = Boolean(requester && isManager(requester.role));
        if (request.enrolmentId) {
          const enrolment = await tx.enrolment.findFirst({ where: { id: request.enrolmentId, centerId: ctx.center.id }, include: { group: { select: { mainTeacherId: true } } } });
          const stillOwned = enrolment && (requesterIsManager || enrolment.teacherId === request.requesterId || (!enrolment.teacherId && enrolment.group?.mainTeacherId === request.requesterId));
          if (!stillOwned) throw new WorkspaceError("The enrolment ownership changed. This request can no longer be accepted.", 409);
        } else if (request.groupId) {
          const group = await tx.teachingGroup.findFirst({ where: { id: request.groupId, centerId: ctx.center.id } });
          if (!group || (group.mainTeacherId !== request.requesterId && !requesterIsManager)) {
            throw new WorkspaceError("The class ownership changed. This request can no longer be accepted.", 409);
          }
        }
        await applyTransfer(tx, fresh);
        const updated = await tx.transferRequest.updateMany({
          where: { id, status: "PENDING", targetTeacherId: ctx.user.id },
          data: { status: "ACCEPTED", respondedAt: now, responseMessage: input.responseMessage || null },
        });
        if (!updated.count) throw new WorkspaceError("This request is no longer pending.", 409);
        await recordAudit({
          centerId: ctx.center.id,
          actorId: ctx.user.id,
          entityType: "TransferRequest",
          entityId: id,
          action: "transfer.accepted",
          after: { groupId: request.groupId, enrolmentId: request.enrolmentId, targetTeacherId: ctx.user.id },
        }, tx);
      });
    } else {
      const result = await db.transferRequest.updateMany({
        where: { id, status: "PENDING", targetTeacherId: ctx.user.id },
        data: { status: "DECLINED", respondedAt: now, responseMessage: input.responseMessage || null },
      });
      if (!result.count) throw new WorkspaceError("This request is no longer pending.", 409);
      await recordAudit({
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "TransferRequest",
        entityId: id,
        action: "transfer.declined",
        reason: input.responseMessage || null,
        before: { status: "PENDING" },
        after: { status: "DECLINED", targetTeacherId: ctx.user.id },
      });
    }
  }
  return db.transferRequest.findFirst({ where: { id, centerId: ctx.center.id }, include: transferInclude });
}
