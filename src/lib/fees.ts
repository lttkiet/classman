import { ChargeStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { chargeSchema, paymentSchema, tuitionSetupSchema } from "@/lib/validation";

type Tx = Prisma.TransactionClient;

export async function assertCanManageFees(ctx: WorkspaceContext, learnerId: string) {
  const learner = await db.learner.findFirst({
    where: { id: learnerId, centerId: ctx.center.id },
    include: {
      enrolments: { where: { status: "ACTIVE" }, include: { group: { select: { mainTeacherId: true } } } },
    },
  });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
  if (isManager(ctx.membership.role)) return learner;
  const controlsFees =
    learner.assignedTeacherId === ctx.user.id ||
    learner.enrolments.some((enrolment) => enrolment.teacherId === ctx.user.id || enrolment.group?.mainTeacherId === ctx.user.id);
  if (!controlsFees) throw new WorkspaceError("You are not the fee controller for this student.", 403);
  return learner;
}

export async function listFeeStudents(ctx: WorkspaceContext) {
  const where: Prisma.LearnerWhereInput = { centerId: ctx.center.id, status: "ACTIVE" };
  if (!isManager(ctx.membership.role)) Object.assign(where, learnerAccessWhere(ctx.user.id));
  const learners = await db.learner.findMany({
    where,
    orderBy: { name: "asc" },
    include: {
      enrolments: { where: { status: "ACTIVE" }, include: { tuitionPlan: true, group: { select: { id: true, name: true } } } },
      charges: { where: { status: { not: "CANCELLED" } }, include: { allocations: { include: { payment: { select: { reversedAt: true } } } } } },
      creditEntries: true,
      payments: { where: { reversedAt: null }, select: { amount: true } },
    },
  });
  return learners.map((learner) => {
    const due = learner.charges.reduce((total, charge) => {
      const paid = charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);
      return total + Math.max(0, charge.amount - paid);
    }, 0);
    const moneyCredit = learner.creditEntries.filter((entry) => entry.kind === "MONEY").reduce((sum, entry) => sum + entry.remaining, 0);
    const lessonCredit = learner.creditEntries.filter((entry) => entry.kind === "LESSON").reduce((sum, entry) => sum + entry.remaining, 0);
    return {
      id: learner.id,
      name: learner.name,
      hasEnrolment: learner.enrolments.length > 0,
      classes: learner.enrolments.map((enrolment) => enrolment.group?.name).filter(Boolean),
      due,
      moneyCredit,
      lessonCredit,
      balance: due - Math.max(0, moneyCredit),
      overdue: learner.charges.some((charge) => {
        const paid = charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);
        return charge.amount > paid && charge.dueAt !== null && charge.dueAt < new Date();
      }),
    };
  });
}

export async function getLearnerFees(ctx: WorkspaceContext, learnerId: string) {
  const learner = await db.learner.findFirst({
    where: { id: learnerId, centerId: ctx.center.id },
    include: {
      enrolments: {
        orderBy: { createdAt: "desc" },
        include: { group: { select: { id: true, name: true } }, teacher: { select: { id: true, name: true } }, tuitionPlan: true },
      },
      charges: {
        orderBy: { createdAt: "desc" },
        include: { allocations: { include: { payment: { select: { id: true, reversedAt: true, recordedAt: true } } } } },
      },
      payments: {
        orderBy: { recordedAt: "desc" },
        select: {
          id: true,
          amount: true,
          method: true,
          reference: true,
          note: true,
          recordedAt: true,
          reversedAt: true,
          reversalReason: true,
          proofFileName: true,
          recordedBy: { select: { name: true } },
          allocations: { include: { charge: { select: { description: true } } } },
        },
      },
      creditEntries: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
  const isManagerUser = isManager(ctx.membership.role);
  if (!isManagerUser) await assertCanManageFees(ctx, learnerId);
  return { ...learner, canManage: true, isManager: isManagerUser };
}

function chargePaid(charge: { amount: number; allocations: { amount: number; payment: { reversedAt: Date | null } }[] }) {
  return charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);
}

async function refreshChargeStatuses(tx: Tx, chargeIds: string[]) {
  for (const chargeId of chargeIds) {
    const charge = await tx.charge.findUnique({ where: { id: chargeId }, include: { allocations: { include: { payment: { select: { reversedAt: true } } } } } });
    if (!charge || charge.status === "CANCELLED") continue;
    const paid = chargePaid(charge);
    const status: ChargeStatus = paid <= 0 ? "OPEN" : paid >= charge.amount ? "PAID" : "PARTIAL";
    await tx.charge.update({ where: { id: chargeId }, data: { status } });
  }
}

export async function recordPayment(
  ctx: WorkspaceContext,
  input: unknown,
  proof?: { fileName: string; contentType: string; data: Uint8Array },
) {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid payment.", 422);
  const data = parsed.data;
  await assertCanManageFees(ctx, data.learnerId);

  return db.$transaction(async (tx) => {
    const charges = await tx.charge.findMany({
      where: { id: { in: (data.allocations ?? []).map((allocation) => allocation.chargeId) }, centerId: ctx.center.id, learnerId: data.learnerId },
      include: { allocations: { include: { payment: { select: { reversedAt: true } } } } },
    });
    if (charges.length !== new Set((data.allocations ?? []).map((allocation) => allocation.chargeId)).size) {
      throw new WorkspaceError("One of the selected charges does not belong to this student.", 422);
    }
    let allocated = 0;
    for (const allocation of data.allocations ?? []) {
      const charge = charges.find((item) => item.id === allocation.chargeId);
      if (!charge || charge.status === "CANCELLED") throw new WorkspaceError("A selected charge is no longer payable.", 409);
      const remaining = charge.amount - chargePaid(charge);
      if (allocation.amount > remaining) throw new WorkspaceError("A payment allocation is larger than the charge balance.", 422);
      allocated += allocation.amount;
    }
    if (allocated > data.amount) throw new WorkspaceError("Allocations cannot exceed the payment amount.", 422);
    const remainder = data.amount - allocated;
    const payment = await tx.payment.create({
      data: {
        centerId: ctx.center.id,
        learnerId: data.learnerId,
        amount: data.amount,
        method: data.method,
        reference: data.reference || null,
        note: data.note || null,
        recordedById: ctx.user.id,
        proofFileName: proof?.fileName ?? null,
        proofContentType: proof?.contentType ?? null,
        proofData: proof ? Buffer.from(proof.data) : null,
        allocations: { create: (data.allocations ?? []).map((allocation) => ({ chargeId: allocation.chargeId, amount: allocation.amount })) },
      },
      select: {
        id: true,
        amount: true,
        method: true,
        reference: true,
        note: true,
        recordedAt: true,
        proofFileName: true,
        allocations: true,
      },
    });
    if (remainder > 0) {
      await tx.creditEntry.create({
        data: {
          centerId: ctx.center.id,
          learnerId: data.learnerId,
          kind: "MONEY",
          quantity: remainder,
          remaining: remainder,
          reason: `Unallocated payment received ${payment.id}`,
        },
      });
    }
    await refreshChargeStatuses(tx, (data.allocations ?? []).map((allocation) => allocation.chargeId));
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Payment",
      entityId: payment.id,
      action: "payment.recorded",
      after: { amount: data.amount, method: data.method, allocations: data.allocations ?? [], remainder },
    }, tx);
    return { payment, remainder };
  });
}

export async function reversePayment(ctx: WorkspaceContext, paymentId: string, reason: string) {
  if (!reason.trim()) throw new WorkspaceError("A reason is required to reverse a payment.", 422);
  const existing = await db.payment.findFirst({ where: { id: paymentId, centerId: ctx.center.id }, include: { allocations: true } });
  if (!existing) throw new WorkspaceError("Payment not found.", 404);
  if (existing.reversedAt) throw new WorkspaceError("This payment has already been reversed.", 409);
  await assertCanManageFees(ctx, existing.learnerId);
  return db.$transaction(async (tx) => {
    const payment = await tx.payment.update({ where: { id: paymentId }, data: { reversedAt: new Date(), reversalReason: reason.trim() } });
    // A payment may have left an unallocated remainder as store credit. Reversing
    // the payment must release only that credit, never the allocated portion.
    const remainderCredit = await tx.creditEntry.findFirst({
      where: {
        centerId: ctx.center.id,
        learnerId: existing.learnerId,
        kind: "MONEY",
        reason: `Unallocated payment received ${existing.id}`,
      },
    });
    if (remainderCredit && remainderCredit.remaining > 0) {
      await tx.creditEntry.update({ where: { id: remainderCredit.id }, data: { remaining: 0 } });
    }
    await refreshChargeStatuses(tx, existing.allocations.map((allocation) => allocation.chargeId));
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Payment",
      entityId: paymentId,
      action: "payment.reversed",
      reason: reason.trim(),
      before: { amount: existing.amount },
    }, tx);
    return payment;
  });
}

export async function createCharge(ctx: WorkspaceContext, input: unknown) {
  const parsed = chargeSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid charge.", 422);
  await assertCanManageFees(ctx, parsed.data.learnerId);
  if (parsed.data.enrolmentId) {
    const enrolment = await db.enrolment.findFirst({ where: { id: parsed.data.enrolmentId, centerId: ctx.center.id, learnerId: parsed.data.learnerId } });
    if (!enrolment) throw new WorkspaceError("Enrolment not found for this student.", 404);
  }
  const charge = await db.charge.create({
    data: {
      centerId: ctx.center.id,
      learnerId: parsed.data.learnerId,
      enrolmentId: parsed.data.enrolmentId || null,
      description: parsed.data.description,
      amount: parsed.data.amount,
      dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
      source: parsed.data.source || "MANUAL",
      note: parsed.data.note || null,
    },
  });
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Charge", entityId: charge.id, action: "charge.created", after: { amount: charge.amount, description: charge.description } });
  return charge;
}

export async function cancelCharge(ctx: WorkspaceContext, chargeId: string, reason: string) {
  if (!reason.trim()) throw new WorkspaceError("A reason is required to cancel a charge.", 422);
  const charge = await db.charge.findFirst({ where: { id: chargeId, centerId: ctx.center.id } });
  if (!charge) throw new WorkspaceError("Charge not found.", 404);
  await assertCanManageFees(ctx, charge.learnerId);
  if (charge.status === "CANCELLED") throw new WorkspaceError("This charge is already cancelled.", 409);
  const result = await db.$transaction(async (tx) => {
    const updated = await tx.charge.update({ where: { id: chargeId }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledReason: reason.trim() } });
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Charge",
      entityId: chargeId,
      action: "charge.cancelled",
      reason: reason.trim(),
      before: { amount: charge.amount, status: charge.status },
    }, tx);
    return updated;
  });
  return result;
}

const firstChargeMode = tuitionSetupSchema.shape.firstChargeMode;
type TuitionSetup = z.infer<typeof tuitionSetupSchema>;

export function tuitionFromEnrolment(input: Record<string, unknown>) {
  const parsed = tuitionSetupSchema.partial().safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid tuition plan.", 422);
  return parsed.data;
}

export async function setupTuition(
  tx: Tx,
  ctx: WorkspaceContext,
  enrolment: { id: string; learnerId: string; startDate: Date },
  setup: TuitionSetup,
) {
  if (!setup.type) return null;
  if (!setup.amount || setup.amount < 1) throw new WorkspaceError("Tuition amount is required.", 422);
  const plan = await tx.tuitionPlan.create({
    data: {
      centerId: ctx.center.id,
      enrolmentId: enrolment.id,
      type: setup.type,
      amount: setup.amount,
      periodType: setup.type === "FIXED_PERIOD" ? setup.periodType ?? "MONTH" : null,
      periodStart: setup.type === "FIXED_PERIOD" ? enrolment.startDate : null,
      periodEnd: setup.type === "FIXED_PERIOD" ? new Date(enrolment.startDate.getTime() + (setup.periodType === "TERM" ? 90 : 30) * 86400000) : null,
      credits: setup.type === "PACKAGE" ? setup.credits ?? 0 : null,
      purchasedAt: new Date(),
      expiresAt: setup.expiresAt ? new Date(setup.expiresAt) : null,
    },
  });

  let amount = plan.amount;
  const mode = setup.firstChargeMode ?? "FULL";
  if (mode === "PRORATED") {
    const periodDays = plan.periodType === "TERM" ? 90 : 30;
    const elapsed = Math.max(0, Math.floor((Date.now() - enrolment.startDate.getTime()) / 86400000));
    const remaining = Math.max(0, periodDays - elapsed);
    amount = Math.round((plan.amount * remaining) / periodDays);
  } else if (mode === "CUSTOM") {
    if (!setup.firstChargeAmount || setup.firstChargeAmount < 1) throw new WorkspaceError("Enter the custom first charge amount.", 422);
    amount = setup.firstChargeAmount;
  }
  if ((mode === "PRORATED" || mode === "CUSTOM") && !setup.firstChargeNote?.trim()) {
    throw new WorkspaceError("Add a note explaining the first charge.", 422);
  }

  const charge = await tx.charge.create({
    data: {
      centerId: ctx.center.id,
      learnerId: enrolment.learnerId,
      enrolmentId: enrolment.id,
      description: plan.type === "PACKAGE" ? `Tuition package — ${plan.credits ?? 0} lessons` : `Tuition — ${plan.periodType?.toLowerCase() ?? "period"}`,
      amount,
      dueAt: enrolment.startDate,
      source: plan.type === "PACKAGE" ? "PACKAGE" : "PERIOD",
      note: setup.firstChargeNote || null,
    },
  });

  let credit = null;
  if (plan.type === "PACKAGE" && (plan.credits ?? 0) > 0) {
    credit = await tx.creditEntry.create({
      data: {
        centerId: ctx.center.id,
        learnerId: enrolment.learnerId,
        kind: "LESSON",
        quantity: plan.credits ?? 0,
        remaining: plan.credits ?? 0,
        reason: `Package purchased ${plan.id}`,
        expiresAt: plan.expiresAt,
      },
    });
  }
  await recordAudit({
    centerId: ctx.center.id,
    actorId: ctx.user.id,
    entityType: "TuitionPlan",
    entityId: plan.id,
    action: "tuition.created",
    after: { type: plan.type, amount: plan.amount, credits: plan.credits, firstCharge: { mode, amount, note: setup.firstChargeNote ?? null }, chargeId: charge.id },
  }, tx);
  return { plan, charge, credit };
}

export { firstChargeMode };
