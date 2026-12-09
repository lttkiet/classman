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
