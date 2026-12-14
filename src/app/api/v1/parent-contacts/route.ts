import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson } from "@/lib/http";
import { paginated, parsePagination, readEnumParam, readStringParam } from "@/lib/pagination";
import { parentContactSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const filters: Prisma.ParentContactWhereInput[] = [];
    if (!isManager(ctx.membership.role)) filters.push({ learner: learnerAccessWhere(ctx.user.id) });
    const learnerId = readStringParam(request, "learnerId", 80);
    if (learnerId) filters.push({ learnerId });
    const receivesUpdates = readEnumParam(request, "receivesUpdates", ["true", "false"] as const);
    if (receivesUpdates) filters.push({ receivesUpdates: receivesUpdates === "true" });
    const where: Prisma.ParentContactWhereInput = {
      centerId: ctx.center.id,
      ...(filters.length ? { AND: filters } : {}),
    };
    const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
    const [contacts, total] = await Promise.all([
      db.parentContact.findMany({
        where,
        include: { learner: { select: { id: true, name: true, status: true } } },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        skip: pagination.skip,
        take: pagination.take,
      }),
      db.parentContact.count({ where }),
    ]);
    return NextResponse.json(paginated(contacts, total, pagination));
  } catch (error) {
    return jsonError(error, request);
  }
}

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
    return jsonError(error, request);
  }
}
