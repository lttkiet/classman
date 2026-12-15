import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { advisoryXactLock } from "@/lib/db-lock";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson, validationError } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

const recurringTuitionSchema = z.object({
  targetType: z.enum(["CLASS", "GRADE"]),
  targetId: z.string().min(1),
  tuitionType: z.enum(["FIXED_PERIOD", "PACKAGE"]).nullable(),
  tuitionAmount: z.number().int().min(1).nullable().optional(),
  tuitionPeriodType: z.enum(["MONTH", "TERM"]).nullable().optional(),
  tuitionCredits: z.number().int().min(1).nullable().optional(),
  generateCharges: z.boolean().optional(),
  chargeDescription: z.string().trim().min(1).max(160).optional(),
  dueAt: z.iso.datetime().nullable().optional(),
});

type RecurringTuition = z.infer<typeof recurringTuitionSchema>;

function billingPeriodRange(reference: Date, periodType: string | null | undefined) {
  const spanMonths = periodType === "TERM" ? 3 : 1;
  const year = reference.getUTCFullYear();
  const monthIndex = reference.getUTCMonth();
  const periodMonth = Math.floor(monthIndex / spanMonths) * spanMonths;
  const start = new Date(Date.UTC(year, periodMonth, 1));
  const end = new Date(Date.UTC(year, periodMonth + spanMonths, 1));
  return { start, end };
}

async function applyRecurringTuition(
  ctx: Awaited<ReturnType<typeof requireWorkspace>>,
  data: RecurringTuition,
  tx: Prisma.TransactionClient,
) {
  await advisoryXactLock(tx, `tuition:${data.targetType}:${data.targetId}`);

  if (data.tuitionType && !data.tuitionAmount) {
    throw new WorkspaceError("Enter the tuition amount.", 422);
  }
  if (data.tuitionType === "FIXED_PERIOD" && !data.tuitionPeriodType) {
    throw new WorkspaceError("Choose monthly or term billing.", 422);
  }

  const tuitionFields = data.tuitionType
    ? {
        tuitionType: data.tuitionType,
        tuitionAmount: data.tuitionAmount ?? null,
        tuitionPeriodType: data.tuitionType === "FIXED_PERIOD" ? (data.tuitionPeriodType ?? "MONTH") : null,
        tuitionCredits: data.tuitionType === "PACKAGE" ? (data.tuitionCredits ?? null) : null,
      }
    : {
        tuitionType: null,
        tuitionAmount: null,
        tuitionPeriodType: null,
        tuitionCredits: null,
      };

  let targetName = "";
  let learnerIds: string[] = [];

  if (data.targetType === "CLASS") {
    const existing = await tx.teachingGroup.findFirst({
      where: { id: data.targetId, centerId: ctx.center.id },
      select: { id: true, name: true },
    });
    if (!existing) throw new WorkspaceError("Class not found.", 404);
    targetName = existing.name;

    await tx.teachingGroup.update({ where: { id: existing.id }, data: tuitionFields });

    if (data.generateCharges) {
      const enrolments = await tx.enrolment.findMany({
        where: { centerId: ctx.center.id, groupId: existing.id, status: "ACTIVE" },
        select: { learnerId: true },
      });
      learnerIds = [...new Set(enrolments.map((item) => item.learnerId))];
    }
  } else {
    const existing = await tx.grade.findFirst({
      where: { id: data.targetId, centerId: ctx.center.id },
      select: { id: true, name: true },
    });
    if (!existing) throw new WorkspaceError("Grade not found.", 404);
    targetName = existing.name;

    await tx.grade.update({ where: { id: existing.id }, data: tuitionFields });

    if (data.generateCharges) {
      const enrolments = await tx.enrolment.findMany({
        where: {
          centerId: ctx.center.id,
          status: "ACTIVE",
          group: { gradeId: existing.id },
        },
        select: { learnerId: true },
      });
      learnerIds = [...new Set(enrolments.map((item) => item.learnerId))];
    }
  }

  let chargesCreated = 0;
  const source = data.targetType === "CLASS" ? "CLASS_RECURRING" : "GRADE_RECURRING";
  if (data.generateCharges && data.tuitionType && data.tuitionAmount && learnerIds.length > 0) {
    const description =
      data.chargeDescription?.trim() ||
      `${data.tuitionPeriodType === "TERM" ? "Term tuition" : "Monthly tuition"} · ${targetName}`;
    const dueDate = data.dueAt ? new Date(data.dueAt) : null;
    const periodType = data.tuitionPeriodType ?? "MONTH";
    const { start: periodStart, end: periodEnd } = billingPeriodRange(dueDate ?? new Date(), periodType);
    const recurringKey = `Recurring ${data.targetType.toLowerCase()}:${data.targetId}`;

    for (const learnerId of learnerIds) {
      const duplicate = await tx.charge.findFirst({
        where: {
          centerId: ctx.center.id,
          learnerId,
          source,
          note: recurringKey,
          status: { not: "CANCELLED" },
          // Deduplicate per billing period so a later month or term can
          // still be generated, while a repeated request for the same period
          // is idempotent even when there is no due date.
          ...(dueDate
            ? { dueAt: { gte: periodStart, lt: periodEnd } }
            : { OR: [{ dueAt: null }, { dueAt: { gte: periodStart, lt: periodEnd } }] }),
        },
        select: { id: true },
      });
      if (duplicate) continue;

      await tx.charge.create({
        data: {
          centerId: ctx.center.id,
          learnerId,
          description,
          note: recurringKey,
          amount: data.tuitionAmount,
          dueAt: dueDate,
          source,
        },
      });
      chargesCreated += 1;
    }
  }

  await recordAudit(
    {
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: data.targetType === "CLASS" ? "TeachingGroup" : "Grade",
      entityId: data.targetId,
      action: "tuition.configured",
      after: { ...tuitionFields, chargesCreated, source },
    },
    tx,
  );

  return { saved: true, chargesCreated };
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    if (!isManager(ctx.membership.role)) {
      throw new WorkspaceError("Only owners and managers can configure class or grade tuition.", 403);
    }

    const parsed = recurringTuitionSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw validationError(parsed.error.issues, "Invalid recurring tuition settings.");
    }
    const data = parsed.data;

    const result = await withIdempotency(
      ctx,
      request,
      "tuition.recurring",
      hashRequest(data),
      async (tx) => ({
        status: 200,
        body: { data: await applyRecurringTuition(ctx, data, tx) },
      }),
    );
    return NextResponse.json(result.body, {
      status: result.status,
      headers: result.replayed ? { "Idempotency-Replayed": "true" } : undefined,
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
