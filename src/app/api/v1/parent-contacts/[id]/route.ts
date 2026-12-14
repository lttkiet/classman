import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson } from "@/lib/http";
import { parentContactSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

async function requireContact(ctx: Awaited<ReturnType<typeof requireWorkspace>>, id: string) {
  const contact = await db.parentContact.findFirst({
    where: { id, centerId: ctx.center.id, ...(isManager(ctx.membership.role) ? {} : { learner: learnerAccessWhere(ctx.user.id) }) },
  });
  if (!contact) throw new WorkspaceError("Parent contact not found.", 404);
  return contact;
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const contact = await requireContact(ctx, id);
    const parsed = parentContactSchema.partial().safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid parent contact.", 422);
    const data = parsed.data;
    const updated = await db.$transaction(async (tx) => {
      if (data.isPrimary) await tx.parentContact.updateMany({ where: { learnerId: contact.learnerId, isPrimary: true, id: { not: id } }, data: { isPrimary: false } });
      return tx.parentContact.update({
        where: { id },
        data: {
          name: data.name,
          relationship: data.relationship,
          email: data.email === undefined ? undefined : data.email || null,
          phone: data.phone === undefined ? undefined : data.phone || null,
          isPrimary: data.isPrimary,
          receivesUpdates: data.receivesUpdates,
        },
      });
    });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "ParentContact", entityId: id, action: "parent_contact.updated", before: { name: contact.name, email: contact.email, phone: contact.phone, isPrimary: contact.isPrimary } });
    return NextResponse.json({ data: updated });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const contact = await requireContact(ctx, id);
    await db.parentContact.delete({ where: { id } });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "ParentContact", entityId: id, action: "parent_contact.deleted", before: { name: contact.name, email: contact.email } });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
