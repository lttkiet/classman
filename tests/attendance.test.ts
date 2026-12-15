import assert from "node:assert/strict";
import test from "node:test";
import { moduleLoader } from "./load-module.ts";

const loadAttendance = () => {
  const overrides = {
    "@/lib/db": { db: {} },
  };
  return moduleLoader(overrides)("src/lib/attendance.ts") as typeof import("../src/lib/attendance.ts");
};

test("previewEffect - present consumes one package credit", () => {
  const { previewEffect } = loadAttendance();
  const result = previewEffect("PRESENT", true, false);
  assert.equal(result.code, "CONSUMED");
  assert.equal(result.delta, -1);
});

test("previewEffect - late consumes one package credit", () => {
  const { previewEffect } = loadAttendance();
  assert.equal(previewEffect("LATE", true, false).delta, -1);
});

test("previewEffect - absence with notice preserves a package credit", () => {
  const { previewEffect } = loadAttendance();
  const result = previewEffect("ABSENT_WITH_NOTICE", true, true);
  assert.equal(result.code, "PRESERVED");
  assert.equal(result.delta, 0);
});

test("previewEffect - absence without notice consumes a package credit", () => {
  const { previewEffect } = loadAttendance();
  assert.equal(previewEffect("ABSENT_WITHOUT_NOTICE", true, false).code, "CONSUMED");
});

test("previewEffect - centre cancellation preserves a package credit", () => {
  const { previewEffect } = loadAttendance();
  assert.equal(previewEffect("CENTRE_CANCELLED", true, false).code, "PRESERVED");
});

test("previewEffect - a fixed-period plan has no lesson credit change", () => {
  const { previewEffect } = loadAttendance();
  assert.equal(previewEffect("PRESENT", false, false).code, "NO_PACKAGE");
});

class WorkspaceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

test("saveAttendance requires a reason to correct a completed session", async () => {
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        teachingSession: {
          findFirst: async () => ({
            id: "session-1",
            centerId: "center-1",
            teacherId: "teacher-1",
            status: "COMPLETED",
            completedAt: new Date("2026-10-06T10:00:00.000Z"),
            covers: [],
            participants: [{ id: "p-1", learnerId: "learner-1", attendance: "PRESENT", noticeGiven: false, feeDelta: 0, creditEntryId: null }],
          }),
        },
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => false },
    "@/lib/audit": { recordAudit: async () => undefined },
  });
  const attendance = load<typeof import("../src/lib/attendance.ts")>("src/lib/attendance.ts");
  const ctx = {
    center: { id: "center-1" },
    user: { id: "teacher-1" },
    membership: { role: "TEACHER" },
  } as never;

  await assert.rejects(
    () => attendance.saveAttendance(ctx, "session-1", { entries: [{ learnerId: "learner-1", attendance: "LATE" }] }),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );
});
