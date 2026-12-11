import { centerSchema, libraryDocumentSchema } from "../src/lib/validation.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { resourceSchemas } from "../src/lib/validation.ts";

test("validates workspace timezone and currency formats", () => {
  assert.equal(centerSchema.safeParse({ name: "Bright Path", timezone: "Asia/Ho_Chi_Minh", currency: "VND" }).success, true);
  assert.equal(centerSchema.safeParse({ name: "Bright Path", timezone: "Not/A_Timezone", currency: "VND" }).success, false);
  assert.equal(centerSchema.safeParse({ name: "Bright Path", timezone: "UTC", currency: "US" }).success, false);
});

test("validates learner records and rejects incomplete names", () => {
  assert.equal(resourceSchemas.learners.safeParse({ name: "Ari Nguyen", email: "ari@example.test" }).success, true);
  assert.equal(resourceSchemas.learners.safeParse({ name: "A" }).success, false);
});

test("grades contain classes and class labels use subject plus optional grade", () => {
  assert.equal(resourceSchemas.grades.safeParse({ name: "Grade 6" }).success, true);
  assert.equal(resourceSchemas.grades.safeParse({ name: "" }).success, false);
  assert.equal(resourceSchemas.groups.safeParse({ name: "6A", subject: "Math", gradeId: "grade-6" }).success, true);
  assert.equal(resourceSchemas.groups.safeParse({ name: "6A", subject: "Math" }).success, true);
  assert.equal(resourceSchemas.groups.safeParse({ name: "6A" }).success, false);
});

test("validates session timestamps and attendance updates", () => {
  const valid = { title: "Conversation practice", learnerId: "learner-1", startsAt: "2026-10-06T03:00:00.000Z", endsAt: "2026-10-06T04:00:00.000Z", attendance: "PRESENT" };
  assert.equal(resourceSchemas.sessions.safeParse(valid).success, true);
  assert.equal(resourceSchemas.sessions.partial().safeParse({ attendance: "LATE" }).success, true);
});

test("validates assignment state and progress score bounds", () => {
  assert.equal(resourceSchemas.assignments.safeParse({ title: "Read chapter", learnerId: "learner-1", status: "ASSIGNED" }).success, true);
  assert.equal(resourceSchemas.progress.safeParse({ learnerId: "learner-1", subject: "Speaking", score: 110 }).success, false);
});

test("libraryDocumentSchema validates scopes and gradeId/groupId presence properly", () => {


  // COMMON scope: shouldn't have gradeId or groupId
  assert.equal(libraryDocumentSchema.safeParse({ title: "Rules", scope: "COMMON" }).success, true);
  assert.equal(libraryDocumentSchema.safeParse({ title: "Rules", scope: "COMMON", gradeId: "g1" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ title: "Rules", scope: "COMMON", groupId: "c1" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ title: "Rules", scope: "COMMON", gradeId: "g1", groupId: "c1" }).success, false);

  // GRADE scope: should have gradeId, shouldn't have groupId
  assert.equal(libraryDocumentSchema.safeParse({ title: "G1 Math", scope: "GRADE", gradeId: "g1" }).success, true);
  assert.equal(libraryDocumentSchema.safeParse({ title: "G1 Math", scope: "GRADE" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ title: "G1 Math", scope: "GRADE", groupId: "c1" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ title: "G1 Math", scope: "GRADE", gradeId: "g1", groupId: "c1" }).success, false);

  // CLASS scope: should have groupId, shouldn't have gradeId
  assert.equal(libraryDocumentSchema.safeParse({ title: "C1 Test", scope: "CLASS", groupId: "c1" }).success, true);
  assert.equal(libraryDocumentSchema.safeParse({ title: "C1 Test", scope: "CLASS" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ title: "C1 Test", scope: "CLASS", gradeId: "g1" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ title: "C1 Test", scope: "CLASS", gradeId: "g1", groupId: "c1" }).success, false);
});
