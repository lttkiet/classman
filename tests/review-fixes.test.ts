import assert from "node:assert/strict";
import test from "node:test";
import { moduleLoader } from "./load-module.ts";

class WorkspaceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

test("creating a schedule without a main teacher fails before writing a pattern", async () => {
  let created = false;
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        teachingGroup: {
          findFirst: async () => ({ id: "group-1", mainTeacherId: null, status: "ACTIVE" }),
        },
        schedulePattern: {
          create: async () => {
            created = true;
            return { id: "pattern-1" };
          },
        },
      },
    },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => true },
  });
  const schedule = load<typeof import("../src/lib/schedule.ts")>("src/lib/schedule.ts");
  const ctx = {
    center: { id: "center-1", timezone: "UTC" },
    user: { id: "manager-1" },
    membership: { role: "MANAGER" },
  } as never;

  await assert.rejects(
    () => schedule.createSchedulePattern(ctx, {
      groupId: "group-1",
      weekdays: [1],
      startTime: "09:00",
      endTime: "10:00",
      effectiveFrom: "2026-10-01T00:00:00.000Z",
    }),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );
  assert.equal(created, false);
});

test("teachers only see shared notes from other teachers", async () => {
  let capturedWhere: unknown;
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        lessonNote: {
          findMany: async ({ where }: { where?: unknown }) => {
            capturedWhere = where;
            return [];
          },
          count: async () => 0,
        },
      },
    },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": {
      isManager: () => false,
      canCreateResource: () => true,
      canUpdateResource: () => true,
      canDeleteResource: () => true,
      canManageClass: () => false,
      canSeeAllCenterRecords: () => false,
    },
    "@/lib/access-scope": {
      learnerAccessWhere: () => ({ assignedTeacherId: "teacher-1" }),
      groupAccessWhere: () => ({ mainTeacherId: "teacher-1" }),
    },
    "@/lib/audit": { recordAudit: async () => undefined },
  });
  const api = load<typeof import("../src/lib/api.ts")>("src/lib/api.ts");
  const ctx = {
    center: { id: "center-1" },
    user: { id: "teacher-1" },
    membership: { role: "TEACHER" },
  } as never;

  await api.listResource(ctx, "notes");

  assert.deepEqual(JSON.parse(JSON.stringify(capturedWhere)), {
    centerId: "center-1",
    AND: [{
      OR: [
        { teacherId: "teacher-1" },
        { visibility: "SHARED", learner: { assignedTeacherId: "teacher-1" } },
      ],
    }],
  });
});

test("teachers can see general lesson templates alongside their classes", async () => {
  let capturedWhere: unknown;
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        lesson: {
          findMany: async ({ where }: { where?: unknown }) => {
            capturedWhere = where;
            return [];
          },
          count: async () => 0,
        },
      },
    },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": {
      isManager: () => false,
      canCreateResource: () => true,
      canUpdateResource: () => true,
      canDeleteResource: () => true,
      canManageClass: () => false,
      canSeeAllCenterRecords: () => false,
    },
    "@/lib/access-scope": {
      learnerAccessWhere: () => ({ assignedTeacherId: "teacher-1" }),
      groupAccessWhere: () => ({ mainTeacherId: "teacher-1" }),
    },
    "@/lib/audit": { recordAudit: async () => undefined },
  });
  const api = load<typeof import("../src/lib/api.ts")>("src/lib/api.ts");
  const ctx = {
    center: { id: "center-1" },
    user: { id: "teacher-1" },
    membership: { role: "TEACHER" },
  } as never;

  await api.listResource(ctx, "lessons");

  assert.deepEqual(JSON.parse(JSON.stringify(capturedWhere)), {
    centerId: "center-1",
    AND: [{
      OR: [
        { group: { mainTeacherId: "teacher-1" } },
        { grade: { classes: { some: { mainTeacherId: "teacher-1" } } } },
        { groupId: null, gradeId: null },
      ],
    }],
  });
});

test("removing a student from their only class is rejected", async () => {
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        teachingGroup: {
          findFirst: async () => ({ id: "group-1", centerId: "center-1", mainTeacherId: "manager-1" }),
        },
        learner: {
          findFirst: async () => ({ id: "learner-1", name: "Ari" }),
        },
        enrolment: { count: async () => 0 },
        groupLearner: { count: async () => 0 },
      },
    },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": {
      isManager: () => true,
      canCreateResource: () => true,
      canUpdateResource: () => true,
      canDeleteResource: () => true,
      canManageClass: () => true,
      canSeeAllCenterRecords: () => true,
    },
    "@/lib/access-scope": {
      learnerAccessWhere: () => ({}),
      groupAccessWhere: () => ({}),
    },
    "@/lib/audit": { recordAudit: async () => undefined },
  });
  const api = load<typeof import("../src/lib/api.ts")>("src/lib/api.ts");
  const ctx = {
    center: { id: "center-1" },
    user: { id: "manager-1" },
    membership: { role: "MANAGER" },
  } as never;

  await assert.rejects(
    () => api.removeGroupLearner(ctx, "group-1", "learner-1"),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );
});
