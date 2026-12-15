import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson } from "@/lib/http";
import { libraryVisibilityWhere } from "@/lib/library-access";
import { materialSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const parsed = materialSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid material.", 422);
    const data = parsed.data;
    const manager = isManager(ctx.membership.role);
    if (data.sessionId) {
      const session = await db.teachingSession.findFirst({
        where: {
          id: data.sessionId,
          centerId: ctx.center.id,
          ...(manager ? {} : {
            OR: [
              { teacherId: ctx.user.id },
              { covers: { some: { teacherId: ctx.user.id } } },
            ],
          }),
        },
        select: { id: true },
      });
      if (!session) {
        const exists = await db.teachingSession.findFirst({ where: { id: data.sessionId, centerId: ctx.center.id }, select: { id: true } });
        if (!exists) throw new WorkspaceError("Session not found.", 404);
        throw new WorkspaceError("Only the session teacher, a substitute, or a manager can add session materials.", 403);
      }
    }
    if (data.groupId) {
      const group = await db.teachingGroup.findFirst({ where: { id: data.groupId, centerId: ctx.center.id } });
      if (!group) throw new WorkspaceError("Class not found.", 404);
      if (!manager && group.mainTeacherId !== ctx.user.id) throw new WorkspaceError("Only the class main teacher or a manager can add class materials.", 403);
    }
    if (data.documentId) {
      const document = await db.libraryDocument.findFirst({
        where: { id: data.documentId, centerId: ctx.center.id, ...libraryVisibilityWhere(ctx.membership.role, ctx.user.id) },
        select: { id: true },
      });
      if (!document) throw new WorkspaceError("Library document not found.", 404);
    }
    const material = await db.material.create({
      data: {
        centerId: ctx.center.id,
        sessionId: data.sessionId || null,
        groupId: data.groupId || null,
        title: data.title,
        url: data.url || null,
        documentId: data.documentId || null,
        uploadedById: ctx.user.id,
      },
    });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Material", entityId: material.id, action: "material.added", after: { title: material.title, sessionId: material.sessionId, groupId: material.groupId, url: material.url } });
    return NextResponse.json({ data: material }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
