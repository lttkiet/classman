import { ChargeStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { paginated, parsePagination, readDateParam, readEnumParam, readStringParam } from "@/lib/pagination";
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

export async function listFeeStudents(ctx: WorkspaceContext, request?: Request) {
  const filters: Prisma.LearnerWhereInput[] = [{ status: "ACTIVE" }];
  if (!isManager(ctx.membership.role)) filters.push(learnerAccessWhere(ctx.user.id));
  const q = readStringParam(request, "q", 80);
  if (q) {
    filters.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.LearnerWhereInput = {
    centerId: ctx.center.id,
    AND: filters,
  };
  const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
  const [learners, total] = await Promise.all([
    db.learner.findMany({
      where,
      orderBy: { name: "asc" },
      skip: pagination.skip,
      take: pagination.take,
      include: {
        enrolments: { where: { status: "ACTIVE" }, include: { tuitionPlan: true, group: { select: { id: true, name: true } } } },
        charges: { where: { status: { not: "CANCELLED" } }, include: { allocations: { include: { payment: { select: { reversedAt: true } } } } } },
        creditEntries: true,
        payments: { where: { reversedAt: null }, select: { amount: true } },
      },
    }),
    db.learner.count({ where }),
  ]);
  const rows = learners.map((learner) => {
    const due = learner.charges.reduce((total, charge) => {
      const paid = charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);
      return total + Math.max(0, charge.amount - paid);
    }, 0);
    const now = new Date();
    const usable = (entry: { expiresAt: Date | null }) => !entry.expiresAt || entry.expiresAt > now;
    const moneyCredit = learner.creditEntries.filter((entry) => entry.kind === "MONEY" && usable(entry)).reduce((sum, entry) => sum + entry.remaining, 0);
    const lessonCredit = learner.creditEntries.filter((entry) => entry.kind === "LESSON" && usable(entry)).reduce((sum, entry) => sum + entry.remaining, 0);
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
  return paginated(rows, total, pagination);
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

export async function listPayments(ctx: WorkspaceContext, request?: Request) {
  const filters: Prisma.PaymentWhereInput[] = [];
  if (!isManager(ctx.membership.role)) filters.push({ learner: learnerAccessWhere(ctx.user.id) });

  const learnerId = readStringParam(request, "learnerId", 80);
  if (learnerId) filters.push({ learnerId });
  const method = readEnumParam(request, "method", ["CASH", "BANK_TRANSFER", "OTHER"] as const);
  if (method) filters.push({ method });
  const reversed = readEnumParam(request, "reversed", ["true", "false"] as const);
  if (reversed) filters.push({ reversedAt: reversed === "true" ? { not: null } : null });
  const from = readDateParam(request, "from");
  const to = readDateParam(request, "to");
  if (from) filters.push({ recordedAt: { gte: from } });
  if (to) filters.push({ recordedAt: { lte: to } });

  const where: Prisma.PaymentWhereInput = {
    centerId: ctx.center.id,
    ...(filters.length ? { AND: filters } : {}),
  };
  const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
  const [rows, total] = await Promise.all([
    db.payment.findMany({
      where,
      orderBy: { recordedAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
      select: {
        id: true,
        learnerId: true,
        amount: true,
        method: true,
        reference: true,
        note: true,
        recordedAt: true,
        reversedAt: true,
        reversalReason: true,
        proofFileName: true,
        learner: { select: { id: true, name: true } },
        recordedBy: { select: { id: true, name: true } },
        allocations: {
          select: {
            amount: true,
            charge: { select: { id: true, description: true, amount: true } },
          },
        },
      },
    }),
    db.payment.count({ where }),
  ]);
  return paginated(rows, total, pagination);
}

export async function listCharges(ctx: WorkspaceContext, request?: Request) {
  const filters: Prisma.ChargeWhereInput[] = [];
  if (!isManager(ctx.membership.role)) filters.push({ learner: learnerAccessWhere(ctx.user.id) });

  const learnerId = readStringParam(request, "learnerId", 80);
  if (learnerId) filters.push({ learnerId });
  const source = readStringParam(request, "source", 40);
  if (source) filters.push({ source });
  const status = readEnumParam(request, "status", ["OPEN", "PARTIAL", "PAID", "CANCELLED"] as const);
  if (status) filters.push({ status });
  const q = readStringParam(request, "q", 80);
  if (q) filters.push({ description: { contains: q, mode: "insensitive" } });
  const dueFrom = readDateParam(request, "dueFrom");
  const dueTo = readDateParam(request, "dueTo");
  if (dueFrom) filters.push({ dueAt: { gte: dueFrom } });
  if (dueTo) filters.push({ dueAt: { lte: dueTo } });
  const overdue = readEnumParam(request, "overdue", ["true", "false"] as const);
  if (overdue === "true") {
    filters.push({ dueAt: { lt: new Date() }, status: { in: ["OPEN", "PARTIAL"] } });
  } else if (overdue === "false") {
    filters.push({ OR: [{ dueAt: null }, { dueAt: { gte: new Date() } }, { status: { in: ["PAID", "CANCELLED"] } }] });
  }

  const where: Prisma.ChargeWhereInput = {
    centerId: ctx.center.id,
    ...(filters.length ? { AND: filters } : {}),
  };
  const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
  const [rows, total] = await Promise.all([
    db.charge.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
      select: {
        id: true,
        learnerId: true,
        enrolmentId: true,
        description: true,
        amount: true,
        dueAt: true,
        status: true,
        source: true,
        note: true,
        createdAt: true,
        cancelledAt: true,
        cancelledReason: true,
        learner: { select: { id: true, name: true } },
      },
    }),
    db.charge.count({ where }),
  ]);
  return paginated(rows, total, pagination);
}

function chargePaid(charge: { amount: number; allocations: { amount: number; payment: { reversedAt: Date | null } }[] }) {
  return charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);
}

async function refreshChargeStatuses(tx: Tx, chargeIds: string[]) {
  const ids = [...new Set(chargeIds)].filter(Boolean);
  if (!ids.length) return;
  // Read every affected charge in one query, then update statuses in batches
  // instead of issuing a read and a write per charge.
  const charges = await tx.charge.findMany({
    where: { id: { in: ids } },
    include: { allocations: { include: { payment: { select: { reversedAt: true } } } } },
  });
  const byStatus: Record<ChargeStatus, string[]> = { OPEN: [], PARTIAL: [], PAID: [], CANCELLED: [] };
  for (const charge of charges) {
    if (charge.status === "CANCELLED") continue;
    const paid = chargePaid(charge);
    const status: ChargeStatus = paid <= 0 ? "OPEN" : paid >= charge.amount ? "PAID" : "PARTIAL";
    if (status !== charge.status) byStatus[status].push(charge.id);
  }
  for (const status of ["OPEN", "PARTIAL", "PAID"] as const) {
    if (byStatus[status].length) {
      await tx.charge.updateMany({ where: { id: { in: byStatus[status] } }, data: { status } });
    }
  }
}

export async function recordPayment(
  ctx: WorkspaceContext,
  input: unknown,
  proof?: { fileName: string; contentType: string; data: Uint8Array },
  existingTx?: Tx,
) {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid payment.", 422);
  const data = parsed.data;
  await assertCanManageFees(ctx, data.learnerId);
  const allocationChargeIds = (data.allocations ?? []).map((allocation) => allocation.chargeId);
  if (new Set(allocationChargeIds).size !== allocationChargeIds.length) {
    throw new WorkspaceError("Each charge can only be allocated once per payment.", 422);
  }

  const run = async (tx: Tx) => {
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${data.learnerId}`);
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
          sourcePaymentId: payment.id,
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
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export async function reversePayment(
  ctx: WorkspaceContext,
  paymentId: string,
  reason: string,
  existingTx?: Tx,
) {
  if (!reason.trim()) throw new WorkspaceError("A reason is required to reverse a payment.", 422);
  const existing = await db.payment.findFirst({ where: { id: paymentId, centerId: ctx.center.id }, include: { allocations: true } });
  if (!existing) throw new WorkspaceError("Payment not found.", 404);
  if (existing.reversedAt) throw new WorkspaceError("This payment has already been reversed.", 409);
  await assertCanManageFees(ctx, existing.learnerId);

  const run = async (tx: Tx) => {
    // Lock the learner ledger, not just the payment, so credit redemptions and
    // other payments for this learner cannot interleave with the reversal.
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${existing.learnerId}`);
    const fresh = await tx.payment.findFirst({
      where: { id: paymentId, centerId: ctx.center.id },
      include: { allocations: true },
    });
    if (!fresh) throw new WorkspaceError("Payment not found.", 404);
    if (fresh.reversedAt) throw new WorkspaceError("This payment has already been reversed.", 409);
    const now = new Date();
    const affectedChargeIds = new Set(fresh.allocations.map((allocation) => allocation.chargeId));
    const reversedCreditPaymentIds: string[] = [];

    // A credit-applied payment consumed store credit. Reversing it must put the
    // consumed credit back before the charge is reopened.
    if (fresh.creditEntryId) {
      const entry = await tx.creditEntry.findFirst({
        where: { id: fresh.creditEntryId, centerId: ctx.center.id, learnerId: fresh.learnerId },
        select: { id: true, quantity: true, remaining: true },
      });
      if (entry) {
        const restored = Math.min(entry.quantity, entry.remaining + fresh.amount);
        if (restored !== entry.remaining) {
          await tx.creditEntry.update({ where: { id: entry.id }, data: { remaining: restored } });
        }
      }
    } else if (fresh.reference === "CREDIT_APPLIED") {
      // Legacy credit-applied payments predate the explicit link. Restore the
      // amount to money-credit rows with room, oldest first.
      const entries = await tx.creditEntry.findMany({
        where: { centerId: ctx.center.id, learnerId: fresh.learnerId, kind: "MONEY" },
        orderBy: { createdAt: "asc" },
      });
      let left = fresh.amount;
      for (const entry of entries) {
        if (left <= 0) break;
        const room = Math.max(0, entry.quantity - entry.remaining);
        const restore = Math.min(room, left);
        if (restore > 0) {
          await tx.creditEntry.update({ where: { id: entry.id }, data: { remaining: entry.remaining + restore } });
          left -= restore;
        }
      }
    }

    // Find the store credit created from this payment's unallocated remainder.
    // The explicit sourcePaymentId link is authoritative; the reason fallback
    // keeps reversals working for credit rows created before the link existed.
    let remainderCredits = await tx.creditEntry.findMany({
      where: { centerId: ctx.center.id, learnerId: fresh.learnerId, kind: "MONEY", sourcePaymentId: fresh.id },
    });
    if (!remainderCredits.length) {
      remainderCredits = await tx.creditEntry.findMany({
        where: { centerId: ctx.center.id, learnerId: fresh.learnerId, kind: "MONEY", reason: `Unallocated payment received ${fresh.id}` },
      });
    }

    for (const credit of remainderCredits) {
      // Any part of this credit that was already applied to charges is held by
      // credit-applied payments. Reverse those payments so the charges reopen
      // instead of leaving a half-reversed ledger.
      const creditPayments = await tx.payment.findMany({
        where: { centerId: ctx.center.id, learnerId: fresh.learnerId, creditEntryId: credit.id, reversedAt: null },
        select: { id: true, allocations: { select: { chargeId: true } } },
      });
      for (const creditPayment of creditPayments) {
        await tx.payment.update({
          where: { id: creditPayment.id },
          data: { reversedAt: now, reversalReason: `Original payment reversed: ${reason.trim()}` },
        });
        for (const allocation of creditPayment.allocations) affectedChargeIds.add(allocation.chargeId);
        reversedCreditPaymentIds.push(creditPayment.id);
      }
      if (credit.remaining !== 0) {
        await tx.creditEntry.update({ where: { id: credit.id }, data: { remaining: 0 } });
      }
    }

    const payment = await tx.payment.update({ where: { id: paymentId }, data: { reversedAt: now, reversalReason: reason.trim() } });
    await refreshChargeStatuses(tx, [...affectedChargeIds]);
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Payment",
      entityId: paymentId,
      action: "payment.reversed",
      reason: reason.trim(),
      before: { amount: fresh.amount },
      after: { reversedCreditPayments: reversedCreditPaymentIds },
    }, tx);
    return payment;
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export async function createCharge(
  ctx: WorkspaceContext,
  input: unknown,
  existingTx?: Tx,
) {
  const parsed = chargeSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid charge.", 422);
  await assertCanManageFees(ctx, parsed.data.learnerId);

  const run = async (tx: Tx) => {
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${parsed.data.learnerId}`);
    if (parsed.data.enrolmentId) {
      const enrolment = await tx.enrolment.findFirst({ where: { id: parsed.data.enrolmentId, centerId: ctx.center.id, learnerId: parsed.data.learnerId } });
      if (!enrolment) throw new WorkspaceError("Enrolment not found for this student.", 404);
    }
    const charge = await tx.charge.create({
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
    await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Charge", entityId: charge.id, action: "charge.created", after: { amount: charge.amount, description: charge.description } }, tx);
    return charge;
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export async function cancelCharge(
  ctx: WorkspaceContext,
  chargeId: string,
  reason: string,
  existingTx?: Tx,
) {
  if (!reason.trim()) throw new WorkspaceError("A reason is required to cancel a charge.", 422);
  const charge = await db.charge.findFirst({ where: { id: chargeId, centerId: ctx.center.id } });
  if (!charge) throw new WorkspaceError("Charge not found.", 404);
  await assertCanManageFees(ctx, charge.learnerId);

  const run = async (tx: Tx) => {
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${charge.learnerId}`);
    const fresh = await tx.charge.findFirst({
      where: { id: chargeId, centerId: ctx.center.id },
      include: { allocations: { include: { payment: { select: { reversedAt: true } } } } },
    });
    if (!fresh) throw new WorkspaceError("Charge not found.", 404);
    if (fresh.status === "CANCELLED") throw new WorkspaceError("This charge is already cancelled.", 409);
    if (chargePaid(fresh) > 0) {
      throw new WorkspaceError("This charge has payments applied. Reverse those payments before cancelling it.", 409);
    }
    const updated = await tx.charge.update({ where: { id: chargeId }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledReason: reason.trim() } });
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Charge",
      entityId: chargeId,
      action: "charge.cancelled",
      reason: reason.trim(),
      before: { amount: fresh.amount, status: fresh.status },
    }, tx);
    return updated;
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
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

export const applyCreditSchema = z.object({
  amount: z.number().int().min(1).optional(),
  note: z.string().trim().max(500).optional().nullable(),
});

export async function applyMoneyCredit(
  ctx: WorkspaceContext,
  chargeId: string,
  input: unknown,
  existingTx?: Tx,
) {
  const parsed = applyCreditSchema.safeParse(input ?? {});
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid credit amount.", 422);

  const initialCharge = await db.charge.findFirst({ where: { id: chargeId, centerId: ctx.center.id } });
  if (!initialCharge) throw new WorkspaceError("Charge not found.", 404);
  await assertCanManageFees(ctx, initialCharge.learnerId);

  const run = async (tx: Tx) => {
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${initialCharge.learnerId}`);
    const charge = await tx.charge.findFirst({
      where: { id: chargeId, centerId: ctx.center.id },
      include: { allocations: { include: { payment: { select: { reversedAt: true } } } } },
    });
    if (!charge) throw new WorkspaceError("Charge not found.", 404);
    if (charge.status === "CANCELLED" || charge.status === "PAID") {
      throw new WorkspaceError("This charge cannot receive credit.", 409);
    }
    const remainingDue = charge.amount - chargePaid(charge);
    if (remainingDue <= 0) throw new WorkspaceError("This charge is already settled.", 409);

    const now = new Date();
    const entries = await tx.creditEntry.findMany({
      where: {
        centerId: ctx.center.id,
        learnerId: charge.learnerId,
        kind: "MONEY",
        remaining: { gt: 0 },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "asc" },
    });
    const available = entries.reduce((sum, entry) => sum + entry.remaining, 0);
    if (available <= 0) throw new WorkspaceError("No available money credit for this student.", 409);

    const toApply = parsed.data.amount ?? Math.min(remainingDue, available);
    if (toApply > remainingDue) throw new WorkspaceError("Credit amount exceeds the remaining charge balance.", 422);
    if (toApply > available) throw new WorkspaceError("Credit amount exceeds available store credit.", 422);

    let left = toApply;
    let remainingAvailable = available;
    const payments = [];
    for (const entry of entries) {
      if (left <= 0) break;
      const take = Math.min(left, entry.remaining);
      if (take <= 0) continue;
      await tx.creditEntry.update({ where: { id: entry.id }, data: { remaining: { decrement: take } } });
      // One payment per credit entry keeps reversal exact: reversing a payment
      // restores the same credit row it consumed.
      const payment = await tx.payment.create({
        data: {
          centerId: ctx.center.id,
          learnerId: charge.learnerId,
          amount: take,
          method: "OTHER",
          reference: "CREDIT_APPLIED",
          note: parsed.data.note?.trim() || "Applied from store credit",
          recordedById: ctx.user.id,
          creditEntryId: entry.id,
          allocations: { create: [{ chargeId: charge.id, amount: take }] },
        },
        include: { allocations: true },
      });
      payments.push(payment);
      left -= take;
      remainingAvailable -= take;
    }
    if (left > 0 || !payments.length) throw new WorkspaceError("No available money credit for this student.", 409);

    await refreshChargeStatuses(tx, [charge.id]);
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Charge",
      entityId: charge.id,
      action: "charge.credit_applied",
      after: { amount: toApply, paymentIds: payments.map((payment) => payment.id), remainingAvailable },
    }, tx);
    return { payment: payments[0], payments, applied: toApply };
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export const creditAdjustmentSchema = z.object({
  kind: z.enum(["LESSON", "MONEY"]),
  delta: z.number().int().refine((n) => n !== 0, "Adjustment must be non-zero."),
  reason: z.string().trim().min(1, "Add a reason for this credit adjustment.").max(500),
  expiresAt: z.iso.datetime().nullable().optional(),
});

export async function adjustLearnerCredits(
  ctx: WorkspaceContext,
  learnerId: string,
  input: unknown,
  existingTx?: Tx,
) {
  const parsed = creditAdjustmentSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid credit adjustment.", 422);
  await assertCanManageFees(ctx, learnerId);
  const { kind, delta, reason, expiresAt } = parsed.data;

  const run = async (tx: Tx) => {
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${learnerId}`);
    if (delta > 0) {
      const entry = await tx.creditEntry.create({
        data: {
          centerId: ctx.center.id,
          learnerId,
          kind,
          quantity: delta,
          remaining: delta,
          reason,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
        },
      });
      await recordAudit({
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "CreditEntry",
        entityId: entry.id,
        action: "credit.adjusted",
        reason,
        after: { kind, delta },
      }, tx);
      return entry;
    }

    const toDeduct = Math.abs(delta);
    const entries = await tx.creditEntry.findMany({
      where: { centerId: ctx.center.id, learnerId, kind, remaining: { gt: 0 } },
      orderBy: { createdAt: "asc" },
    });
    const available = entries.reduce((sum, entry) => sum + entry.remaining, 0);
    if (available < toDeduct) {
      throw new WorkspaceError("Not enough remaining credits to deduct.", 422);
    }
    let left = toDeduct;
    for (const entry of entries) {
      if (left <= 0) break;
      const take = Math.min(left, entry.remaining);
      await tx.creditEntry.update({ where: { id: entry.id }, data: { remaining: { decrement: take } } });
      left -= take;
    }
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Learner",
      entityId: learnerId,
      action: "credit.adjusted",
      reason,
      after: { kind, delta },
    }, tx);
    return { learnerId, kind, delta, remaining: available - toDeduct };
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export const renewPackageSchema = z.object({
  credits: z.number().int().min(1).max(1000).optional(),
  amount: z.number().int().min(1).optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
  note: z.string().trim().max(500).optional().nullable(),
});

export async function renewPackage(
  ctx: WorkspaceContext,
  enrolmentId: string,
  input: unknown,
  existingTx?: Tx,
) {
  const parsed = renewPackageSchema.safeParse(input ?? {});
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid package renewal.", 422);

  const enrolment = await db.enrolment.findFirst({
    where: { id: enrolmentId, centerId: ctx.center.id },
    include: { tuitionPlan: true, group: { select: { mainTeacherId: true } } },
  });
  if (!enrolment) throw new WorkspaceError("Enrolment not found.", 404);
  if (enrolment.status !== "ACTIVE") throw new WorkspaceError("Only active enrolments can be renewed.", 409);
  if (!isManager(ctx.membership.role) && enrolment.teacherId !== ctx.user.id && enrolment.group?.mainTeacherId !== ctx.user.id) {
    throw new WorkspaceError("Only the fee controller or a manager can renew this package.", 403);
  }
  if (enrolment.tuitionPlan && enrolment.tuitionPlan.type !== "PACKAGE") {
    throw new WorkspaceError("Only package tuition plans can be renewed.", 409);
  }

  const credits = parsed.data.credits ?? enrolment.tuitionPlan?.credits ?? 0;
  const amount = parsed.data.amount ?? enrolment.tuitionPlan?.amount ?? 0;
  if (credits < 1 || amount < 1) {
    throw new WorkspaceError("Specify both credits and amount for the package renewal.", 422);
  }

  const run = async (tx: Tx) => {
    await advisoryXactLock(tx, `fees:learner:${ctx.center.id}:${enrolment.learnerId}`);
    const now = new Date();
    const previousExpiry = enrolment.tuitionPlan?.expiresAt ?? null;
    // Never inherit an already-expired date: renewed credits would be unusable
    // the moment they are issued. A future shared expiry is still inherited.
    const expiresAt = parsed.data.expiresAt === undefined
      ? previousExpiry && previousExpiry > now ? previousExpiry : null
      : parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;

    const plan = enrolment.tuitionPlan
      ? await tx.tuitionPlan.update({
          where: { id: enrolment.tuitionPlan.id },
          data: { amount, credits, purchasedAt: new Date(), expiresAt },
        })
      : await tx.tuitionPlan.create({
          data: {
            centerId: ctx.center.id,
            enrolmentId: enrolment.id,
            type: "PACKAGE",
            amount,
            credits,
            purchasedAt: new Date(),
            expiresAt,
          },
        });

    const charge = await tx.charge.create({
      data: {
        centerId: ctx.center.id,
        learnerId: enrolment.learnerId,
        enrolmentId: enrolment.id,
        description: `Package renewal — ${credits} lessons`,
        amount,
        dueAt: new Date(),
        source: "PACKAGE",
        note: parsed.data.note?.trim() || null,
      },
    });

    const credit = await tx.creditEntry.create({
      data: {
        centerId: ctx.center.id,
        learnerId: enrolment.learnerId,
        kind: "LESSON",
        quantity: credits,
        remaining: credits,
        reason: `Package renewed ${plan.id}`,
        expiresAt,
      },
    });

    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Enrolment",
      entityId: enrolment.id,
      action: "tuition.renewed",
      after: { planId: plan.id, credits, amount, chargeId: charge.id, creditId: credit.id },
    }, tx);

    return { plan, charge, credit };
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export { firstChargeMode };
