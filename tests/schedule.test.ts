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
