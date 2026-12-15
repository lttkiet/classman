import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAssignedLearner } from "@/lib/api";
import { jsonError } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id: learnerId } = await params;
    const learner = await db.learner.findFirst({
      where: { id: learnerId, centerId: ctx.center.id },
      select: { id: true },
    });
    if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
    await requireAssignedLearner(ctx, learnerId);

    const [missedParticipants, preservedCredits] = await Promise.all([
      db.sessionParticipant.findMany({
        where: {
          centerId: ctx.center.id,
          learnerId,
          attendance: { in: ["ABSENT_WITH_NOTICE", "EXCUSED", "CENTRE_CANCELLED"] },
          session: { makeUps: { none: { status: { not: "CANCELLED" } } } },
        },
        include: {
          session: {
            select: {
              id: true,
              title: true,
              startsAt: true,
              endsAt: true,
              group: { select: { id: true, name: true } },
              teacher: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { session: { startsAt: "desc" } },
        take: 50,
      }),
      db.creditEntry.findMany({
        where: {
          centerId: ctx.center.id,
          learnerId,
          kind: "LESSON",
          remaining: { gt: 0 },
          sourceSessionId: { not: null },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        select: { id: true, sourceSessionId: true, remaining: true, expiresAt: true },
      }),
    ]);

    const creditBySession = new Map(preservedCredits.map((c) => [c.sourceSessionId, c]));
    const data = missedParticipants.map((p) => ({
      sessionId: p.session.id,
      title: p.session.title,
      startsAt: p.session.startsAt,
      endsAt: p.session.endsAt,
      attendance: p.attendance,
      group: p.session.group,
      teacher: p.session.teacher,
      preservedCredit: creditBySession.get(p.session.id) ?? null,
    }));

    return NextResponse.json({ data });
  } catch (error) {
    return jsonError(error, request);
  }
}
