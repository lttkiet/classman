import test from "node:test";
import assert from "node:assert/strict";
import { moduleLoader } from "./load-module.ts";

class WorkspaceError extends Error {
  status: number;
  fields?: Array<{ field: string; message: string }>;
  constructor(message: string, status = 400, fields?: Array<{ field: string; message: string }>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

test("applyMoneyCredit applies FIFO store credit and settles charge", async () => {
  const creditDecrements: Array<{ id: string; decrement: number }> = [];
  const createdPayments: Array<Record<string, unknown>> = [];
  let updatedChargeStatus = "";

  const tx = {
    charge: {
      findFirst: async () => ({
        id: "charge-1",
        learnerId: "learner-1",
        amount: 500,
        status: "OPEN",
        allocations: [],
      }),
      findUnique: async () => ({
        id: "charge-1",
        amount: 500,
        status: "OPEN",
        allocations: [{ amount: 500, payment: { reversedAt: null } }],
      }),
      findMany: async () => [{
        id: "charge-1",
        amount: 500,
        status: "OPEN",
        allocations: [{ amount: 500, payment: { reversedAt: null } }],
      }],
      update: async ({ data }: { data: { status: string } }) => {
        updatedChargeStatus = data.status;
      },
      updateMany: async ({ data }: { data: { status: string } }) => {
        updatedChargeStatus = data.status;
        return { count: 1 };
      },
    },
    creditEntry: {
      findMany: async () => [
        { id: "c-1", remaining: 200 },
        { id: "c-2", remaining: 400 },
      ],
      update: async ({ where, data }: { where: { id: string }; data: { remaining: { decrement: number } } }) => {
        creditDecrements.push({ id: where.id, decrement: data.remaining.decrement });
      },
    },
    payment: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created = { id: `pay-${createdPayments.length + 1}`, ...data };
        createdPayments.push(created);
        return created;
      },
    },
  };

  const load = moduleLoader({
    "@/lib/db": {
      db: {
        charge: { findFirst: async () => ({ id: "charge-1", learnerId: "learner-1" }) },
        learner: { findFirst: async () => ({ id: "learner-1", assignedTeacherId: "teacher-1", enrolments: [] }) },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
    "@/lib/access-scope": { learnerAccessWhere: () => ({}) },
    "@/lib/audit": { recordAudit: async () => undefined },
  });

  const fees = load<typeof import("../src/lib/fees.ts")>("src/lib/fees.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "manager-1" }, membership: { role: "OWNER" } } as never;

  const result = await fees.applyMoneyCredit(ctx, "charge-1", {});
  assert.equal(result.applied, 500);
  assert.deepEqual(creditDecrements, [
    { id: "c-1", decrement: 200 },
    { id: "c-2", decrement: 300 },
  ]);
  assert.equal(updatedChargeStatus, "PAID");
  assert.deepEqual(createdPayments.map((payment) => ({
    amount: payment.amount,
    creditEntryId: payment.creditEntryId,
    reference: payment.reference,
  })), [
    { amount: 200, creditEntryId: "c-1", reference: "CREDIT_APPLIED" },
    { amount: 300, creditEntryId: "c-2", reference: "CREDIT_APPLIED" },
  ]);
});

test("reversePayment restores the exact credit entry consumed by a credit payment", async () => {
  const creditUpdates: Array<{ id: string; remaining: number }> = [];
  const chargeStatuses: string[] = [];

  const payment = {
    id: "pay-1",
    learnerId: "learner-1",
    amount: 200,
    reference: "CREDIT_APPLIED",
    creditEntryId: "c-1",
    reversedAt: null,
    allocations: [{ chargeId: "charge-1" }],
  };
  const tx = {
    payment: {
      findFirst: async () => payment,
      findMany: async () => [],
      update: async () => ({ ...payment, reversedAt: new Date() }),
    },
    creditEntry: {
      findFirst: async () => ({ id: "c-1", quantity: 500, remaining: 100 }),
      findMany: async () => [],
      update: async ({ where, data }: { where: { id: string }; data: { remaining: number } }) => {
        creditUpdates.push({ id: where.id, remaining: data.remaining });
      },
    },
    charge: {
      findMany: async () => [{
        id: "charge-1",
        amount: 200,
        status: "PARTIAL",
        allocations: [{ amount: 200, payment: { reversedAt: new Date() } }],
      }],
      updateMany: async ({ data }: { data: { status: string } }) => {
        chargeStatuses.push(data.status);
      },
    },
  };

  const load = moduleLoader({
    "@/lib/db": {
      db: {
        payment: { findFirst: async () => payment },
        learner: { findFirst: async () => ({ id: "learner-1", assignedTeacherId: "teacher-1", enrolments: [] }) },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
    "@/lib/access-scope": { learnerAccessWhere: () => ({}) },
    "@/lib/audit": { recordAudit: async () => undefined },
  });

  const fees = load<typeof import("../src/lib/fees.ts")>("src/lib/fees.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "manager-1" }, membership: { role: "OWNER" } } as never;

  await fees.reversePayment(ctx, "pay-1", "Refunded");
  assert.deepEqual(creditUpdates, [{ id: "c-1", remaining: 300 }]);
  assert.deepEqual(chargeStatuses, ["OPEN"]);
});

test("cancelCharge refuses to cancel a charge with live payments", async () => {
  const tx = {
    charge: {
      findFirst: async () => ({
        id: "charge-1",
        learnerId: "learner-1",
        amount: 500,
        status: "PARTIAL",
        allocations: [{ amount: 200, payment: { reversedAt: null } }],
      }),
    },
  };
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        charge: { findFirst: async () => ({ id: "charge-1", learnerId: "learner-1" }) },
        learner: { findFirst: async () => ({ id: "learner-1", assignedTeacherId: "teacher-1", enrolments: [] }) },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
    "@/lib/access-scope": { learnerAccessWhere: () => ({}) },
    "@/lib/audit": { recordAudit: async () => undefined },
  });
  const fees = load<typeof import("../src/lib/fees.ts")>("src/lib/fees.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "manager-1" }, membership: { role: "OWNER" } } as never;

  await assert.rejects(
    () => fees.cancelCharge(ctx, "charge-1", "Mistake"),
    (error: unknown) => error instanceof WorkspaceError && error.status === 409,
  );
});

test("adjustLearnerCredits rejects deducting more than available", async () => {
  const tx = {
    creditEntry: {
      findMany: async () => [{ id: "c-1", remaining: 2 }],
    },
  };
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        learner: { findFirst: async () => ({ id: "learner-1", assignedTeacherId: "teacher-1", enrolments: [] }) },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
    "@/lib/access-scope": { learnerAccessWhere: () => ({}) },
    "@/lib/audit": { recordAudit: async () => undefined },
  });

  const fees = load<typeof import("../src/lib/fees.ts")>("src/lib/fees.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "manager-1" }, membership: { role: "OWNER" } } as never;

  await assert.rejects(
    fees.adjustLearnerCredits(ctx, "learner-1", { kind: "LESSON", delta: -5, reason: "Correction" }),
    (err: unknown) => err instanceof WorkspaceError && err.status === 422,
  );
});

test("generateLessons dryRun previews without writing sessions", async () => {
  let createdCount = 0;
  const tx = {
    schedulePattern: {
      findFirst: async () => ({
        id: "pat-1",
        active: true,
        weekdays: "1,2,3,4,5,6,7",
        startTime: "09:00",
        endTime: "10:00",
        timezone: "UTC",
        effectiveFrom: new Date("2026-12-14T00:00:00.000Z"),
        effectiveTo: new Date("2026-12-16T23:59:59.000Z"),
        group: { id: "grp-1", name: "Math", subject: "Math", mainTeacherId: "t-1", status: "ACTIVE" },
        exceptions: [],
      }),
    },
    enrolment: { findMany: async () => [] },
    teachingSession: {
      findMany: async () => [],
      count: async () => 0,
      create: async () => {
        createdCount += 1;
      },
    },
  };

  const load = moduleLoader({
    "@/lib/db": { db: { $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx) } },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/audit": { recordAudit: async () => undefined },
  });

  const schedule = load<typeof import("../src/lib/schedule.ts")>("src/lib/schedule.ts");
  const ctx = { center: { id: "center-1", timezone: "UTC" }, user: { id: "u-1" } } as never;

  const preview = await schedule.generateLessons(ctx, "pat-1", { dryRun: true });
  assert.equal((preview as { dryRun?: boolean }).dryRun, true);
  assert.equal(createdCount, 0);
});

test("cleanupExpiredRecords purges expired keys, verifications, and stale invitations", async () => {
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        idempotencyKey: { deleteMany: async () => ({ count: 4 }) },
        verification: { deleteMany: async () => ({ count: 2 }) },
        invitation: { deleteMany: async () => ({ count: 1 }) },
      },
    },
  });

  const cleanup = load<typeof import("../src/lib/cleanup.ts")>("src/lib/cleanup.ts");
  const result = await cleanup.cleanupExpiredRecords(new Date("2026-12-14T00:00:00.000Z"));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    idempotencyKeysDeleted: 4,
    verificationsDeleted: 2,
    invitationsDeleted: 1,
  });
});
