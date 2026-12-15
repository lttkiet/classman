import assert from "node:assert/strict";
import test from "node:test";
import { moduleLoader } from "./load-module.ts";

const loadSchedule = () => {
  const overrides = {
    "@/lib/db": { db: {} },
  };
  return moduleLoader(overrides)("src/lib/schedule.ts") as typeof import("../src/lib/schedule.ts");
};

test("parseWeekdays - accepts a comma-separated weekly pattern", () => {
  const { parseWeekdays } = loadSchedule();
  assert.equal(parseWeekdays("1,3,5").join(","), "1,3,5");
});

test("parseWeekdays - ignores invalid values", () => {
  const { parseWeekdays } = loadSchedule();
  assert.equal(parseWeekdays("0,2,8,4").join(","), "2,4");
});

class WorkspaceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

test("addScheduleException cancels only sessions on the skipped local day", async () => {
  const cancelled: Array<{ ids: string[]; reason: string }> = [];
  const audits: Array<Record<string, unknown>> = [];
  const pattern = {
    id: "pattern-1",
    centerId: "center-1",
    timezone: "UTC",
    group: { mainTeacherId: "teacher-1" },
  };
  const sessions = [
    { id: "session-skip", startsAt: new Date("2026-10-06T09:00:00.000Z"), participants: [] },
    { id: "session-keep", startsAt: new Date("2026-10-07T09:00:00.000Z"), participants: [] },
  ];
  const tx = {
    scheduleException: {
      upsert: async () => ({ id: "exception-1", date: new Date("2026-10-06T00:00:00.000Z") }),
    },
    teachingSession: {
      findMany: async () => sessions,
    },
  };
  const load = moduleLoader({
    "@/lib/db": {
      db: {
        schedulePattern: { findFirst: async () => pattern },
        $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      },
    },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": { WorkspaceError },
    "@/lib/access": { isManager: () => false },
    "@/lib/audit": { recordAudit: async (entry: Record<string, unknown>) => { audits.push(entry); } },
    "@/lib/sessions": {
      cancelScheduledSessions: async (_tx: unknown, _ctx: unknown, rows: typeof sessions, reason: string) => {
        cancelled.push({ ids: rows.map((row) => row.id), reason });
        return rows.map((row) => row.id);
      },
    },
  });
  const schedule = load<typeof import("../src/lib/schedule.ts")>("src/lib/schedule.ts");
  const ctx = {
    center: { id: "center-1", timezone: "UTC" },
    user: { id: "teacher-1" },
    membership: { role: "TEACHER" },
  } as never;

  await schedule.addScheduleException(ctx, "pattern-1", {
    date: "2026-10-06T00:00:00.000Z",
    reason: "Holiday",
  });

  assert.deepEqual(cancelled, [{ ids: ["session-skip"], reason: "Holiday" }]);
  assert.equal(audits[0]?.action, "schedule.exception_added");
  assert.deepEqual((audits[0]?.after as { cancelledSessionIds: string[] }).cancelledSessionIds, ["session-skip"]);
});
