import { CenterRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { jsonError, readFormData } from "@/lib/http";
import { libraryVisibilityWhere } from "@/lib/library-access";
import { ALLOWED_LIBRARY_TYPES, validateUpload } from "@/lib/upload";
import { libraryDocumentSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";
import sanitize from "sanitize-filename";

const maxFileSize = 15 * 1024 * 1024;

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const documents = await db.libraryDocument.findMany({
      where: { centerId: ctx.center.id, ...libraryVisibilityWhere(ctx.membership.role, ctx.user.id) },
      select: {
        id: true, scope: true, title: true, description: true, fileName: true,
        contentType: true, size: true, createdAt: true,
        grade: { select: { id: true, name: true } },
        group: { select: { id: true, name: true, grade: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: "desc" },
    });
    const [grades, classes] = ctx.membership.role === CenterRole.TEACHER
      ? [[], []]
      : await Promise.all([
        db.grade.findMany({ where: { centerId: ctx.center.id, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        db.teachingGroup.findMany({ where: { centerId: ctx.center.id, status: "ACTIVE" }, select: { id: true, name: true, grade: { select: { name: true } } }, orderBy: { name: "asc" } }),
      ]);
    return NextResponse.json({ data: { documents, grades, classes } });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace([CenterRole.OWNER, CenterRole.MANAGER]);
    const form = await readFormData(request, maxFileSize + 512 * 1024);
    const parsed = libraryDocumentSchema.safeParse({
      title: form.get("title"),
      description: form.get("description") || undefined,
      scope: form.get("scope"),
      gradeId: form.get("gradeId") || undefined,
      groupId: form.get("groupId") || undefined,
    });
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid document details.", 422);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkspaceError("Choose a document to upload.", 422);
    const validated = await validateUpload(file, {
      allowed: ALLOWED_LIBRARY_TYPES,
      maxBytes: maxFileSize,
      label: "document",
    });

    if (parsed.data.scope === "GRADE") {
      const grade = await db.grade.findFirst({ where: { id: parsed.data.gradeId, centerId: ctx.center.id, status: "ACTIVE" }, select: { id: true } });
      if (!grade) throw new WorkspaceError("Choose an active grade from this center.", 422);
    }
    if (parsed.data.scope === "CLASS") {
      const group = await db.teachingGroup.findFirst({ where: { id: parsed.data.groupId, centerId: ctx.center.id, status: "ACTIVE" }, select: { id: true } });
      if (!group) throw new WorkspaceError("Choose an active class from this center.", 422);
    }

    const document = await db.libraryDocument.create({
      data: {
        centerId: ctx.center.id,
        uploadedById: ctx.user.id,
        title: parsed.data.title,
        description: parsed.data.description || null,
        scope: parsed.data.scope,
        gradeId: parsed.data.scope === "GRADE" ? parsed.data.gradeId : null,
        groupId: parsed.data.scope === "CLASS" ? parsed.data.groupId : null,
        fileName: (sanitize(validated.fileName) || "document").slice(0, 240),
        contentType: validated.contentType,
        size: validated.data.byteLength,
        content: validated.data,
      },
      select: { id: true, title: true },
    });
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "LibraryDocument",
      entityId: document.id,
      action: "library.uploaded",
      after: { title: document.title, scope: parsed.data.scope },
    });
    return NextResponse.json({ data: document }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
