import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { isManager } from "@/lib/access";
import { groupAccessWhere, learnerAccessWhere } from "@/lib/access-scope";
import { setupTuition, tuitionFromEnrolment } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { paginated, parsePagination, readEnumParam, readStringParam } from "@/lib/pagination";
import { enrolmentSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const manager = isManager(ctx.membership.role);
    const filters: Prisma.EnrolmentWhereInput[] = [];
    if (!manager) {
      filters.push({ OR: [{ learner: learnerAccessWhere(ctx.user.id) }, { group: groupAccessWhere(ctx.user.id) }] });
    }
    const status = readEnumParam(request, "status", ["ACTIVE", "ARCHIVED"] as const);
    if (status) filters.push({ status });
    const learnerId = readStringParam(request, "learnerId", 80);
    if (learnerId) filters.push({ learnerId });
    const groupId = readStringParam(request, "groupId", 80);
    if (groupId) filters.push({ groupId });
    const teacherId = readStringParam(request, "teacherId", 80);
    if (teacherId) filters.push({ teacherId });
    const where: Prisma.EnrolmentWhereInput = {
      centerId: ctx.center.id,
      ...(filters.length ? { AND: filters } : {}),
    };
    const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
    const [enrolments, total] = await Promise.all([
      db.enrolment.findMany({
        where,
        include: { learner: true, group: true, teacher: { select: { id: true, name: true } }, tuitionPlan: true },
        orderBy: { createdAt: "desc" },
        skip: pagination.skip,
        take: pagination.take,
      }),
      db.enrolment.count({ where }),
    ]);
    return NextResponse.json(paginated(enrolments, total, pagination));
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const body = await readJson(request);
    const parsed = enrolmentSchema.safeParse(body);
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid enrolment.", 422);
    const data = parsed.data;
    const [learner, group, teacher] = await Promise.all([
      db.learner.findFirst({ where: { id: data.learnerId, centerId: ctx.center.id, status: "ACTIVE" } }),
      data.groupId ? db.teachingGroup.findFirst({ where: { id: data.groupId, centerId: ctx.center.id, status: "ACTIVE" } }) : Promise.resolve(null),
      data.teacherId ? db.membership.findFirst({ where: { centerId: ctx.center.id, userId: data.teacherId } }) : Promise.resolve(null),
    ]);
    if (!learner) throw new WorkspaceError("Student not found.", 404);
    if (data.groupId && !group) throw new WorkspaceError("Class not found.", 404);
    if (data.teacherId && !teacher) throw new WorkspaceError("Teacher not found.", 422);
    const manager = isManager(ctx.membership.role);
    const feeController = data.groupId ? group?.mainTeacherId : data.teacherId ?? ctx.user.id;
    if (!manager && feeController !== ctx.user.id) throw new WorkspaceError("Only the class main teacher, the one-to-one teacher, or a manager can enrol this student.", 403);
    const setup = tuitionFromEnrolment({
      type: data.tuitionType,
      amount: data.amount,
      periodType: data.periodType,
      credits: data.credits,
      expiresAt: data.expiresAt,
      firstChargeMode: data.firstChargeMode,
      firstChargeAmount: data.firstChargeAmount,
      firstChargeNote: data.firstChargeNote,
    });
    const result = await withIdempotency(
      ctx,
      request,
      "enrolments.create",
      hashRequest(body),
      async (tx) => {
        await advisoryXactLock(tx, `enrolment:${ctx.center.id}:${data.learnerId}:${data.groupId ?? data.subject ?? "one-to-one"}`);
        if (await tx.enrolment.findFirst({ where: { centerId: ctx.center.id, learnerId: data.learnerId, groupId: data.groupId ?? undefined, subject: data.groupId ? undefined : data.subject ?? null, status: "ACTIVE" } })) {
          throw new WorkspaceError("This student already has an active enrolment here.", 409);
        }
        const enrolment = await tx.enrolment.create({
          data: {
            centerId: ctx.center.id,
            learnerId: data.learnerId,
            groupId: data.groupId || null,
            teacherId: data.groupId ? data.teacherId || null : data.teacherId || ctx.user.id,
            subject: data.subject ?? group?.subject ?? null,
            level: data.level ?? group?.level ?? null,
            startDate: data.startDate ? new Date(data.startDate) : new Date(),
            endDate: data.endDate ? new Date(data.endDate) : null,
            firstChargeMode: data.firstChargeMode ?? null,
            firstChargeNote: data.firstChargeNote ?? null,
            createdById: ctx.user.id,
          },
        });
        if (data.groupId) await tx.groupLearner.upsert({ where: { groupId_learnerId: { groupId: data.groupId, learnerId: data.learnerId } }, create: { groupId: data.groupId, learnerId: data.learnerId }, update: {} });
        if (!data.groupId && !learner.assignedTeacherId) await tx.learner.update({ where: { id: learner.id }, data: { assignedTeacherId: data.teacherId ?? ctx.user.id } });
        const tuition = await setupTuition(tx, ctx, enrolment, setup);
        return { status: 201, body: { data: { enrolment, tuition } } };
      },
    );
    return NextResponse.json(result.body, {
      status: result.status,
      headers: result.replayed ? { "Idempotency-Replayed": "true" } : undefined,
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
