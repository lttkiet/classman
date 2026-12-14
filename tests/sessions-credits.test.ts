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

test("cancelling, removing participants, and deleting a session refund consumed lesson credits", async () => {
  const creditUpdates: Array<{ id: string; increment: number }> = [];
  const participantUpdates: unknown[] = [];
  const deletedLearners: string[] = [];
  let deletedSessionId = "";

  const baseSession = {
    id: "sess-1",
    centerId: "center-1",
    title: "Algebra",
    startsAt: new Date("2026-12-15T09:00:00.000Z"),
    endsAt: new Date("2026-12-15T10:00:00.000Z"),
    status: "SCHEDULED",
    teacherId: "teacher-1",
    groupId: null,
    participants: [
      { id: "part-1", learnerId: "learner-1", attendance: "PRESENT", markedAt: new Date(), feeDelta: -1, creditEntryId: "credit-1", learner: { id: "learner-1", name: "Minh", level: null } },
      { id: "part-2", learnerId: "learner-2", attendance: "NOT_MARKED", markedAt: null, feeDelta: 0, creditEntryId: null, learner: { id: "learner-2", name: "Lan", level: null } },
    ],
    covers: [],
    group: null,
    teacher: { id: "teacher-1", name: "T" },
    materials: [],
  };

  const tx = {
    teachingSession: {
      findUnique: async () => ({
        status: "SCHEDULED",
        participants: baseSession.participants.map((p) => ({ learnerId: p.learnerId, feeDelta: p.feeDelta, creditEntryId: p.creditEntryId })),
      }),
      update: async ({ data }: { data: { status?: string } }) => ({ ...baseSession, status: data.status ?? baseSession.status }),
      delete: async ({ where }: { where: { id: string } }) => {
        deletedSessionId = where.id;
      },
    },
    sessionParticipant: {
      findMany: async () => baseSession.participants.map((p) => ({ feeDelta: p.feeDelta, creditEntryId: p.creditEntryId })),
      deleteMany: async ({ where }: { where: { learnerId: { in: string[] } } }) => {
        deletedLearners.push(...where.learnerId.in);
      },
      create: async () => undefined,
      updateMany: async (args: unknown) => {
        participantUpdates.push(args);
      },
    },
    creditEntry: {
      update: async ({ where, data }: { where: { id: string }; data: { remaining: { increment: number } } }) => {
        creditUpdates.push({ id: where.id, increment: data.remaining.increment });
      },
    },
  };

  const load = moduleLoader({
    "@/lib/db": {
      db: {
        teachingSession: {
          findFirst: async () => baseSession,
          count: async () => 0,
        },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
    "@/lib/audit": { recordAudit: async () => undefined },
    "@/lib/scope-rules": { canTransitionSession: (from: string, to: string) => from === "SCHEDULED" || from === to },
  });

  const sessions = load<typeof import("../src/lib/sessions.ts")>("src/lib/sessions.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "manager-1" }, membership: { role: "OWNER" } } as never;

  await sessions.updateSession(ctx, "sess-1", { status: "CANCELLED", reason: "Holiday" });
  assert.deepEqual(creditUpdates, [{ id: "credit-1", increment: 1 }]);
  assert.equal(participantUpdates.length, 1);

  creditUpdates.length = 0;
  await sessions.updateSession(ctx, "sess-1", { learnerIds: ["learner-2"], confirmRoster: true });
  assert.deepEqual(deletedLearners, ["learner-1"]);
  assert.deepEqual(creditUpdates, [{ id: "credit-1", increment: 1 }]);

  creditUpdates.length = 0;
  await sessions.deleteSession(ctx, "sess-1");
  assert.equal(deletedSessionId, "sess-1");
  assert.deepEqual(creditUpdates, [{ id: "credit-1", increment: 1 }]);
});

test("saveAttendance locks session and learner credits and uses atomic credit decrement", async () => {
  const locks: string[] = [];
  const updateManyCalls: unknown[] = [];

  const session = {
    id: "sess-1",
    centerId: "center-1",
    teacherId: "teacher-1",
    groupId: null,
    makeUpForId: null,
    status: "SCHEDULED",
    completedAt: null,
    covers: [],
    participants: [
      { id: "part-1", learnerId: "learner-1", attendance: "NOT_MARKED", noticeGiven: false, feeDelta: 0, creditEntryId: null },
    ],
  };

  const tx = {
    teachingSession: {
      findFirst: async () => session,
      update: async () => session,
    },
    enrolment: {
      findFirst: async () => ({ id: "enr-1", tuitionPlan: { type: "PACKAGE" } }),
    },
    creditEntry: {
      findFirst: async () => ({ id: "credit-1", remaining: 1 }),
      updateMany: async (args: unknown) => {
        updateManyCalls.push(args);
        return { count: 1 };
      },
    },
    sessionParticipant: {
      update: async ({ data }: { data: Record<string, unknown> }) => ({ id: "part-1", ...data, learner: { id: "learner-1", name: "Minh" } }),
    },
  };

  const load = moduleLoader({
    "@/lib/db": {
      db: {
        teachingSession: { findFirst: async () => session },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": {
      advisoryXactLock: async (_tx: unknown, key: string) => {
        locks.push(key);
      },
    },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
    "@/lib/audit": { recordAudit: async () => undefined },
  });

  const attendance = load<typeof import("../src/lib/attendance.ts")>("src/lib/attendance.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "manager-1" }, membership: { role: "OWNER" } } as never;

  const result = await attendance.saveAttendance(ctx, "sess-1", {
    entries: [{ learnerId: "learner-1", attendance: "PRESENT" }],
  });

  assert.equal(result.length, 1);
  assert.deepEqual(locks, ["session:center-1:sess-1", "credits:learner:center-1:learner-1"]);
  assert.deepEqual(JSON.parse(JSON.stringify(updateManyCalls)), [
    {
      where: { id: "credit-1", remaining: { gt: 0 } },
      data: { remaining: { decrement: 1 } },
    },
  ]);
});

test("createResource rejects overlapping teacher sessions", async () => {
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        membership: { findFirst: async () => ({ id: "mem-1", role: "TEACHER" }) },
        teachingSession: {
          count: async () => 1,
        },
        grade: {},
        learner: {},
        teachingGroup: {},
        lesson: {},
        lessonNote: {},
        assignment: {},
        progressUpdate: {},
      },
    },
    "@/lib/audit": { recordAudit: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
  });

  const api = load<typeof import("../src/lib/api.ts")>("src/lib/api.ts");
  const ctx = { center: { id: "center-1" }, user: { id: "teacher-1" }, membership: { role: "TEACHER" } } as never;

  await assert.rejects(
    api.createResource(ctx, "sessions", {
      title: "Math",
      startsAt: "2026-12-15T09:00:00.000Z",
      endsAt: "2026-12-15T10:00:00.000Z",
    }),
    (error: unknown) => error instanceof WorkspaceError && error.status === 409,
  );
});
