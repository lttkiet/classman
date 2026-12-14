import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { updateSchedulePattern } from "@/lib/schedule";
import { requireWorkspace } from "@/lib/workspace";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await updateSchedulePattern(await requireWorkspace(), id, await readJson(request)) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const pattern = await db.schedulePattern.findFirst({ where: { id, centerId: ctx.center.id }, include: { group: true } });
    if (!pattern) throw new WorkspaceError("Schedule not found.", 404);
    if (!isManager(ctx.membership.role) && pattern.group.mainTeacherId !== ctx.user.id) throw new WorkspaceError("Only the class main teacher or a manager can delete the schedule.", 403);
    await db.schedulePattern.update({ where: { id }, data: { active: false } });
    await db.teachingSession.updateMany({ where: { patternId: id, status: "SCHEDULED", startsAt: { gt: new Date() } }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.user.id, cancelledReason: "Schedule ended" } });
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "SchedulePattern", entityId: id, action: "schedule.ended" });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
