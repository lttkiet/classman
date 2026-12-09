import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const params = new URL(request.url).searchParams;
    const entityType = params.get("entityType") ?? undefined;
    const entityId = params.get("entityId") ?? undefined;
    const manager = isManager(ctx.membership.role);
    const rows = await db.auditEvent.findMany({
      where: {
        centerId: ctx.center.id,
        ...(entityType ? { entityType } : {}),
        ...(entityId ? { entityId } : {}),
        ...(manager ? {} : { actorId: ctx.user.id }),
      },
      include: { actor: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json({ data: rows });
  } catch (error) {
    return jsonError(error);
  }
}
