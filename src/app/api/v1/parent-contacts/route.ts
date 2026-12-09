import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson } from "@/lib/http";
import { parentContactSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const parsed = parentContactSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid parent contact.", 422);
    const data = parsed.data;
    const learner = await db.learner.findFirst({
      where: { id: data.learnerId, centerId: ctx.center.id, ...(isManager(ctx.membership.role) ? {} : learnerAccessWhere(ctx.user.id)) },
      include: { parentContacts: true },
    });
    if (!learner) throw new WorkspaceError("Student not found or not assigned to you.", 404);
    const first = learner.parentContacts.length === 0;
    const isPrimary = data.isPrimary ?? first;
    const contact = await db.$transaction(async (tx) => {
      if (isPrimary) await tx.parentContact.updateMany({ where: { learnerId: learner.id, isPrimary: true }, data: { isPrimary: false } });
      const created = await tx.parentContact.create({
        data: {
          centerId: ctx.center.id,
          learnerId: learner.id,
          name: data.name,
          relationship: data.relationship || "Parent",
          email: data.email || null,
          phone: data.phone || null,
          isPrimary,
          receivesUpdates: data.receivesUpdates ?? true,
        },
      });
      await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "ParentContact", entityId: created.id, action: "parent_contact.created", after: { name: created.name, relationship: created.relationship, isPrimary: created.isPrimary } }, tx);
      return created;
    });
    return NextResponse.json({ data: contact }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
