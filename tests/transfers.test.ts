import assert from "node:assert/strict";
import test from "node:test";
import { moduleLoader } from "./load-module.ts";

const mockDb: Record<string, unknown> = {};

class MockWorkspaceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const loadTransfers = () => {
  const overrides = {
    "@/lib/db": { db: mockDb },
    "@/lib/workspace": { WorkspaceError: MockWorkspaceError },
  };
  return moduleLoader(overrides)("src/lib/transfers.ts") as typeof import("../src/lib/transfers.ts");
};

function createCtx(role: string = "TEACHER", userId: string = "user-1", centerId: string = "center-1"): import("../src/lib/workspace.ts").WorkspaceContext {
  return {
    user: { id: userId },
    center: { id: centerId },
    membership: { role },
  } as import("../src/lib/workspace.ts").WorkspaceContext;
}

function resetDb() {
  for (const key of Object.keys(mockDb)) delete mockDb[key];
  mockDb.$executeRaw = async () => undefined;
  mockDb.$transaction = async (callback: (tx: unknown) => unknown) => callback(mockDb);
  mockDb.auditEvent = { create: async () => ({}) };
}

test("createTransfer - target must be another teacher in the workspace", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => null };

  await assert.rejects(
    async () => createTransfer(createCtx(), { scope: "CLASS", groupId: "g1", targetTeacherId: "t2" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Choose another teacher from your workspace." && err.status === 422,
  );
});

test("createTransfer - cannot transfer to yourself", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => ({ userId: "user-1", role: "TEACHER" }) };

  await assert.rejects(
    async () => createTransfer(createCtx(), { scope: "CLASS", groupId: "g1", targetTeacherId: "user-1" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Choose another teacher from your workspace." && err.status === 422,
  );
});

test("createTransfer - class must exist", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => ({ userId: "t2", role: "TEACHER" }) };
  mockDb.teachingGroup = { findFirst: async () => null };

  await assert.rejects(
    async () => createTransfer(createCtx(), { scope: "CLASS", groupId: "g1", targetTeacherId: "t2" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Class not found." && err.status === 404,
  );
});

test("createTransfer - only the class main teacher may request a class transfer", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => ({ userId: "t2", role: "TEACHER" }) };
  mockDb.teachingGroup = { findFirst: async () => ({ id: "g1", mainTeacherId: "someone-else", status: "ACTIVE" }) };

  await assert.rejects(
    async () => createTransfer(createCtx(), { scope: "CLASS", groupId: "g1", targetTeacherId: "t2" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Only the class main teacher can request this transfer." && err.status === 403,
  );
});

test("createTransfer - rejects a second pending request for the same class", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => ({ userId: "t2", role: "TEACHER" }) };
  mockDb.teachingGroup = { findFirst: async () => ({ id: "g1", mainTeacherId: "user-1", status: "ACTIVE" }) };
  mockDb.enrolment = { findFirst: async () => ({ learnerId: "l1" }) };
  mockDb.transferRequest = {
    findFirst: async (args: { where: { status?: string } }) => (args.where.status === "PENDING" ? { id: "tr-existing", status: "PENDING" } : null),
  };

  await assert.rejects(
    async () => createTransfer(createCtx(), { scope: "CLASS", groupId: "g1", targetTeacherId: "t2" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "This class or enrolment already has a pending transfer." && err.status === 409,
  );
});

test("createTransfer - creates a class transfer request", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => ({ userId: "t2", role: "TEACHER" }) };
  mockDb.teachingGroup = { findFirst: async () => ({ id: "g1", mainTeacherId: "user-1", status: "ACTIVE" }) };
  mockDb.enrolment = { findFirst: async () => ({ learnerId: "l1" }) };
  let created: Record<string, unknown> | null = null;
  mockDb.transferRequest = {
    findFirst: async (args: { where: { id?: string } }) => (args.where.id ? created : null),
    create: async (args: { data: Record<string, unknown> }) => {
      created = { ...args.data, id: "tr-new" };
      return created;
    },
  };

  const result = await createTransfer(createCtx(), { scope: "CLASS", groupId: "g1", targetTeacherId: "t2", message: "please take this class" });

  assert.ok(result);
  assert.equal(result.groupId, "g1");
  assert.equal(result.learnerId, "l1");
  assert.equal(result.targetTeacherId, "t2");
  assert.equal(result.requesterId, "user-1");
  assert.equal(result.status, "PENDING");
  assert.equal(result.message, "please take this class");
  assert.equal(result.centerId, "center-1");
});

test("createTransfer - enrolment scope requires ownership of the enrolment", async () => {
  resetDb();
  const { createTransfer } = loadTransfers();
  mockDb.membership = { findFirst: async () => ({ userId: "t2", role: "TEACHER" }) };
  mockDb.enrolment = { findFirst: async () => ({ id: "e1", learnerId: "l1", groupId: null, teacherId: "other", group: null, status: "ACTIVE" }) };

  await assert.rejects(
    async () => createTransfer(createCtx(), { scope: "ENROLMENT", enrolmentId: "e1", targetTeacherId: "t2" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "You do not manage this enrolment." && err.status === 403,
  );
});

test("respondToTransfer - only the receiving teacher can accept", async () => {
  resetDb();
  const { respondToTransfer } = loadTransfers();
  mockDb.transferRequest = { findFirst: async () => ({ id: "tr1", status: "PENDING", requesterId: "t1", targetTeacherId: "t2" }) };

  await assert.rejects(
    async () => respondToTransfer(createCtx("TEACHER", "user-1"), "tr1", { action: "accept" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Only the receiving teacher can respond to this request." && err.status === 403,
  );
});

test("respondToTransfer - only the requester can cancel", async () => {
  resetDb();
  const { respondToTransfer } = loadTransfers();
  mockDb.transferRequest = { findFirst: async () => ({ id: "tr1", status: "PENDING", requesterId: "t2", targetTeacherId: "user-2" }) };

  await assert.rejects(
    async () => respondToTransfer(createCtx("TEACHER", "user-1"), "tr1", { action: "cancel" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Only the requesting teacher can cancel this request." && err.status === 403,
  );
});

test("respondToTransfer - not found", async () => {
  resetDb();
  const { respondToTransfer } = loadTransfers();
  mockDb.transferRequest = { findFirst: async () => null };

  await assert.rejects(
    async () => respondToTransfer(createCtx(), "tr1", { action: "accept" }),
    (err: unknown) => err instanceof MockWorkspaceError && err.message === "Transfer request not found." && err.status === 404,
  );
});
