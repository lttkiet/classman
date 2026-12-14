import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { jsonError } from "@/lib/http";
import { paginated, parsePagination, readDateParam, readStringParam } from "@/lib/pagination";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const manager = isManager(ctx.membership.role);
    const filters: Prisma.AuditEventWhereInput[] = [];
    if (!manager) filters.push({ actorId: ctx.user.id });

    const entityType = readStringParam(request, "entityType", 80);
    if (entityType) filters.push({ entityType });
    const entityId = readStringParam(request, "entityId", 80);
    if (entityId) filters.push({ entityId });
    const action = readStringParam(request, "action", 80);
    if (action) filters.push({ action });
    const actorId = readStringParam(request, "actorId", 80);
    if (actorId && manager) filters.push({ actorId });
    const from = readDateParam(request, "from");
    const to = readDateParam(request, "to");
    if (from) filters.push({ createdAt: { gte: from } });
    if (to) filters.push({ createdAt: { lte: to } });

    const where: Prisma.AuditEventWhereInput = {
      centerId: ctx.center.id,
      ...(filters.length ? { AND: filters } : {}),
    };
    const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
    const [rows, total] = await Promise.all([
      db.auditEvent.findMany({
        where,
        include: { actor: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        skip: pagination.skip,
        take: pagination.take,
      }),
      db.auditEvent.count({ where }),
    ]);
    return NextResponse.json(paginated(rows, total, pagination));
  } catch (error) {
    return jsonError(error, request);
  }
}
