import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson } from "@/lib/http";
import { enrolmentSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";
import { z } from "zod";

type RouteContext = { params: Promise<{ id: string }> };

async function requireEnrolment(ctx: Awaited<ReturnType<typeof requireWorkspace>>, id: string) {
  const enrolment = await db.enrolment.findFirst({
    where: { id, centerId: ctx.center.id },
    include: { group: { select: { mainTeacherId: true } } },
  });
  if (!enrolment) throw new WorkspaceError("Enrolment not found.", 404);
  const manager = isManager(ctx.membership.role);
  if (!manager && enrolment.teacherId !== ctx.user.id && enrolment.group?.mainTeacherId !== ctx.user.id) {
    throw new WorkspaceError("Only the fee controller or a manager can change this enrolment.", 403);
  }
  return { enrolment, manager };
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const { enrolment } = await requireEnrolment(ctx, id);
    const parsed = enrolmentSchema.partial().safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid enrolment.", 422);
    const data = parsed.data;
    if (data.groupId !== undefined && data.groupId !== enrolment.groupId) throw new WorkspaceError("Move the student by ending this enrolment and creating a new one.", 422);
    if (data.teacherId) {
      const teacher = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId: data.teacherId } });
      if (!teacher) throw new WorkspaceError("Choose a teacher from this center.", 422);
    }
    if (data.endDate && enrolment.groupId) {
      const remainingClassEnrolments = await db.enrolment.count({
        where: {
          centerId: ctx.center.id,
          learnerId: enrolment.learnerId,
          status: "ACTIVE",
          groupId: { not: null },
          id: { not: id },
        },
      });
      if (remainingClassEnrolments === 0) {
        throw new WorkspaceError("A student must belong to at least one class.", 422);
      }
    }
    const updated = await db.$transaction(async (tx) => {
      const saved = await tx.enrolment.update({
        where: { id },
        data: {
          subject: data.subject === undefined ? undefined : data.subject || null,
          level: data.level === undefined ? undefined : data.level || null,
          teacherId: data.teacherId === undefined ? undefined : data.teacherId || null,
          startDate: data.startDate ? new Date(data.startDate) : undefined,
          endDate: data.endDate === undefined ? undefined : data.endDate ? new Date(data.endDate) : null,
          status: data.endDate ? "ARCHIVED" : undefined,
        },
        include: { learner: true, group: true, tuitionPlan: true },
      });
      if (data.endDate && enrolment.groupId) {
        await tx.groupLearner.deleteMany({ where: { groupId: enrolment.groupId, learnerId: enrolment.learnerId } });
      }
      await recordAudit({
        centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Enrolment", entityId: id, action: "enrolment.updated",
        before: { teacherId: enrolment.teacherId, endDate: enrolment.endDate, status: enrolment.status },
        after: { teacherId: saved.teacherId, endDate: saved.endDate, status: saved.status },
      }, tx);
      return saved;
    });
    return NextResponse.json({ data: updated });
  } catch (error) {
    return jsonError(error, request);
  }
}

const archiveSchema = z.object({ endDate: z.iso.datetime().optional().nullable(), reason: z.string().trim().max(500).optional().nullable() });

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const { enrolment } = await requireEnrolment(ctx, id);
    if (enrolment.groupId) {
      const remainingClassEnrolments = await db.enrolment.count({
        where: {
          centerId: ctx.center.id,
          learnerId: enrolment.learnerId,
          status: "ACTIVE",
          groupId: { not: null },
          id: { not: id },
        },
      });
      if (remainingClassEnrolments === 0) {
        throw new WorkspaceError("A student must belong to at least one class.", 422);
      }
    }
    const body = await readJson(request).catch(() => ({}));
    const parsed = archiveSchema.safeParse(body);
    const endDate = parsed.success && parsed.data.endDate ? new Date(parsed.data.endDate) : new Date();
    await db.$transaction(async (tx) => {
      await tx.enrolment.update({ where: { id }, data: { status: "ARCHIVED", endDate } });
      if (enrolment.groupId) {
        await tx.groupLearner.deleteMany({ where: { groupId: enrolment.groupId, learnerId: enrolment.learnerId } });
      }
      await recordAudit({
        centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Enrolment", entityId: id, action: "enrolment.ended",
        reason: parsed.success ? parsed.data.reason ?? null : null,
        before: { status: enrolment.status, endDate: enrolment.endDate }, after: { status: "ARCHIVED", endDate },
      }, tx);
    });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
