import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson, validationError } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string; learnerId: string }> };

const targetUpdateSchema = z.object({
  status: z.enum(["ASSIGNED", "COMPLETED", "NEEDS_REVIEW"]),
  completedAt: z.iso.datetime().optional().nullable(),
});

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id, learnerId } = await params;
    const parsed = targetUpdateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError(parsed.error.issues, "Invalid homework target update.");

    const target = await db.assignmentTarget.findFirst({
      where: {
        assignmentId: id,
        learnerId,
        assignment: { centerId: ctx.center.id },
        ...(isManager(ctx.membership.role) ? {} : { learner: learnerAccessWhere(ctx.user.id) }),
      },
      include: { assignment: { select: { id: true, title: true } } },
    });
    if (!target) throw new WorkspaceError("Assignment target not found.", 404);

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.assignmentTarget.update({
        where: { id: target.id },
        data: {
          status: parsed.data.status,
          completedAt: parsed.data.status === "COMPLETED"
            ? (parsed.data.completedAt ? new Date(parsed.data.completedAt) : new Date())
            : null,
        },
        include: { learner: { select: { id: true, name: true } } },
      });
      const remaining = await tx.assignmentTarget.count({
        where: { assignmentId: id, status: { not: "COMPLETED" } },
      });
      await tx.assignment.update({
        where: { id },
        data: {
          status: remaining === 0 ? "COMPLETED" : "ASSIGNED",
          completedAt: remaining === 0 ? new Date() : null,
        },
      });
      await recordAudit({
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "AssignmentTarget",
        entityId: target.id,
        action: "homework.updated",
        after: { status: row.status, learnerId, assignment: target.assignment.title },
      }, tx);
      return row;
    });

    return NextResponse.json({ data: updated });
  } catch (error) {
    return jsonError(error, request);
  }
}
