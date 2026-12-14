import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { deleteResource, getResource, updateResource } from "@/lib/api";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

const targetSchema = z.object({
  status: z.enum(["ASSIGNED", "COMPLETED", "NEEDS_REVIEW"]).optional(),
  completedAt: z.iso.datetime().optional().nullable(),
}).passthrough();

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const target = await db.assignmentTarget.findFirst({
      where: {
        id,
        assignment: { centerId: ctx.center.id },
        ...(isManager(ctx.membership.role) ? {} : { learner: learnerAccessWhere(ctx.user.id) }),
      },
      include: { assignment: true, learner: true },
    });
    if (target) return NextResponse.json({ data: target });
    return NextResponse.json({ data: await getResource(ctx, "assignments", id) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const body = await readJson(request);
    const parsed = targetSchema.safeParse(body);
    if (!parsed.success) throw new WorkspaceError("Invalid homework update.", 422);

    const target = await db.assignmentTarget.findFirst({
      where: {
        id,
        assignment: { centerId: ctx.center.id },
        ...(isManager(ctx.membership.role) ? {} : { learner: learnerAccessWhere(ctx.user.id) }),
      },
      include: { assignment: { select: { id: true, title: true } } },
    });

    if (target) {
      if (!parsed.data.status) throw new WorkspaceError("Choose a homework status.", 422);
      const updated = await db.$transaction(async (tx) => {
        const row = await tx.assignmentTarget.update({
          where: { id },
          data: {
            status: parsed.data.status,
            completedAt: parsed.data.status === "COMPLETED" ? (parsed.data.completedAt ? new Date(parsed.data.completedAt) : new Date()) : null,
          },
          include: { learner: { select: { id: true, name: true } } },
        });
        const remaining = await tx.assignmentTarget.count({ where: { assignmentId: target.assignmentId, status: { not: "COMPLETED" } } });
        await tx.assignment.update({ where: { id: target.assignmentId }, data: { status: remaining === 0 ? "COMPLETED" : "ASSIGNED", completedAt: remaining === 0 ? new Date() : null } });
        await recordAudit({
          centerId: ctx.center.id,
          actorId: ctx.user.id,
          entityType: "AssignmentTarget",
          entityId: id,
          action: "homework.updated",
          after: { status: row.status, assignment: target.assignment.title },
        }, tx);
        return row;
      });
      return NextResponse.json({ data: updated });
    }
    const updated = await updateResource(ctx, "assignments", id, body);
    if (parsed.data.status) {
      await db.assignmentTarget.updateMany({
        where: { assignmentId: id },
        data: {
          status: parsed.data.status,
          completedAt: parsed.data.status === "COMPLETED" ? (parsed.data.completedAt ? new Date(parsed.data.completedAt) : new Date()) : null,
        },
      });
    }
    return NextResponse.json({ data: updated });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const target = await db.assignmentTarget.findFirst({ where: { id, assignment: { centerId: ctx.center.id } } });
    if (target) {
      if (!isManager(ctx.membership.role)) throw new WorkspaceError("Only managers can remove a student from homework.", 403);
      await db.assignmentTarget.delete({ where: { id } });
      return new NextResponse(null, { status: 204 });
    }
    await deleteResource(ctx, "assignments", id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
