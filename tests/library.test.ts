import assert from "node:assert/strict";
import test from "node:test";
import { moduleLoader } from "./load-module.ts";
import { libraryDocumentSchema } from "../src/lib/validation.ts";

const load = moduleLoader({});
const { libraryVisibilityWhere } = load<typeof import("../src/lib/library-access.ts")>("src/lib/library-access.ts");
const assignedLearners = {
  some: {
    learner: {
      OR: [
        { assignedTeacherId: "teacher-1" },
        {
          enrolments: {
            some: {
              status: "ACTIVE",
              OR: [{ teacherId: "teacher-1" }, { group: { mainTeacherId: "teacher-1" } }],
            },
          },
        },
      ],
    },
  },
};

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test("teachers see common documents and documents scoped to their assigned classes", () => {
  assert.deepEqual(plain(libraryVisibilityWhere("TEACHER", "teacher-1")), {
    OR: [
      { scope: "COMMON" },
      { scope: "GRADE", grade: { classes: { some: { learners: assignedLearners } } } },
      { scope: "CLASS", group: { learners: assignedLearners } },
    ],
  });
});

test("managers can view the entire center library", () => {
  assert.deepEqual(plain(libraryVisibilityWhere("MANAGER", "manager-1")), {});
});

test("library scope requires exactly its grade or class target", () => {
  const base = { title: "Reading pack", description: "Week one" };
  assert.equal(libraryDocumentSchema.safeParse({ ...base, scope: "COMMON" }).success, true);
  assert.equal(libraryDocumentSchema.safeParse({ ...base, scope: "GRADE", gradeId: "grade-1" }).success, true);
  assert.equal(libraryDocumentSchema.safeParse({ ...base, scope: "CLASS", groupId: "class-1" }).success, true);
  assert.equal(libraryDocumentSchema.safeParse({ ...base, scope: "GRADE", groupId: "class-1" }).success, false);
  assert.equal(libraryDocumentSchema.safeParse({ ...base, scope: "COMMON", gradeId: "grade-1" }).success, false);
});
