import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { jsonError } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const material = await db.material.findFirst({ where: { id, centerId: ctx.center.id } });
    if (!material) throw new WorkspaceError("Material not found.", 404);
    const session = material.sessionId ? await db.teachingSession.findFirst({ where: { id: material.sessionId, centerId: ctx.center.id } }) : null;
    const canDelete = isManager(ctx.membership.role) || material.uploadedById === ctx.user.id || session?.teacherId === ctx.user.id;
    if (!canDelete) throw new WorkspaceError("You cannot remove this material.", 403);
    await db.material.delete({ where: { id } });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Material", entityId: id, action: "material.deleted", before: { title: material.title } });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
