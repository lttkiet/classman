import type { CenterRole, Prisma } from "@prisma/client";
import { learnerAccessWhere } from "@/lib/access-scope";

export function libraryVisibilityWhere(role: CenterRole, userId: string): Prisma.LibraryDocumentWhereInput {
  if (role !== "TEACHER") return {};
  const assignedLearners = { some: { learner: learnerAccessWhere(userId) } };
  return {
    OR: [
      { scope: "COMMON" },
      { scope: "GRADE", grade: { classes: { some: { learners: assignedLearners } } } },
      { scope: "CLASS", group: { learners: assignedLearners } },
    ],
  };
}
