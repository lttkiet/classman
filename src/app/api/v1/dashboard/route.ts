import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { groupAccessWhere, learnerAccessWhere, sessionAccessWhere } from "@/lib/access-scope";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const manager = isManager(ctx.membership.role);
    const now = new Date();
    const nextWeek = new Date(now.getTime() + 7 * 86400000);

    const sessionScope = manager ? {} : sessionAccessWhere(ctx.user.id);
    const learnerScope = manager ? {} : learnerAccessWhere(ctx.user.id);
    const groupScope = manager ? {} : groupAccessWhere(ctx.user.id);

    const [
      upcomingSessionsCount,
      unmarkedAttendanceCount,
      overdueCharges,
      pendingTransfersCount,
      activeLearnersCount,
      activeClassesCount,
    ] = await Promise.all([
      db.teachingSession.count({
        where: {
          centerId: ctx.center.id,
          status: "SCHEDULED",
          startsAt: { gte: now, lte: nextWeek },
          ...sessionScope,
        },
      }),
      db.teachingSession.count({
        where: {
          centerId: ctx.center.id,
          status: { in: ["SCHEDULED", "COMPLETED"] },
          endsAt: { lt: now },
          participants: { some: { attendance: "NOT_MARKED" } },
          ...sessionScope,
        },
      }),
      db.charge.findMany({
        where: {
          centerId: ctx.center.id,
          status: { in: ["OPEN", "PARTIAL"] },
          dueAt: { lt: now },
          ...(manager ? {} : { learner: learnerScope }),
        },
        select: {
          amount: true,
          allocations: {
            where: { payment: { reversedAt: null } },
            select: { amount: true },
          },
        },
      }),
      db.transferRequest.count({
        where: {
          centerId: ctx.center.id,
          status: "PENDING",
          ...(manager ? {} : { OR: [{ requesterId: ctx.user.id }, { targetTeacherId: ctx.user.id }] }),
        },
      }),
      db.learner.count({
        where: { centerId: ctx.center.id, status: "ACTIVE", ...learnerScope },
      }),
      db.teachingGroup.count({
        where: { centerId: ctx.center.id, status: "ACTIVE", ...groupScope },
      }),
    ]);

    const overdueAmount = overdueCharges.reduce((sum, charge) => {
      const paid = charge.allocations.reduce((s, a) => s + a.amount, 0);
      return sum + Math.max(0, charge.amount - paid);
    }, 0);

    return NextResponse.json({
      data: {
        upcomingSessionsCount,
        unmarkedAttendanceCount,
        overdueChargesCount: overdueCharges.length,
        overdueAmount,
        pendingTransfersCount,
        activeLearnersCount,
        activeClassesCount,
      },
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
