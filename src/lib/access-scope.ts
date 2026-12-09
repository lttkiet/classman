import { Prisma } from "@prisma/client";

/**
 * A teacher can see a student when they teach one of the student's current
 * enrolments, are the main teacher of one of the student's classes, or are
 * still the legacy assigned teacher. A teacher who only shared a one-off
 * session sees the student's name in that session but not the full profile.
 */
export function learnerAccessWhere(userId: string): Prisma.LearnerWhereInput {
  return {
    OR: [
      { assignedTeacherId: userId },
      { enrolments: { some: { status: "ACTIVE", OR: [{ teacherId: userId }, { group: { mainTeacherId: userId } }] } } },
    ],
  };
}

export function groupAccessWhere(userId: string): Prisma.TeachingGroupWhereInput {
  return {
    OR: [
      { mainTeacherId: userId },
      { enrolments: { some: { status: "ACTIVE", OR: [{ teacherId: userId }, { group: { mainTeacherId: userId } }] } } },
    ],
  };
}

export function sessionAccessWhere(userId: string): Prisma.TeachingSessionWhereInput {
  return {
    OR: [
      { teacherId: userId },
      { covers: { some: { teacherId: userId } } },
      { participants: { some: { learner: learnerAccessWhere(userId) } } },
    ],
  };
}

export function authoredLearnerHistoryWhere(userId: string): Prisma.LearnerWhereInput {
  return {
    OR: [
      learnerAccessWhere(userId),
      { sessions: { some: { teacherId: userId } } },
      { sessionParts: { some: { session: { teacherId: userId } } } },
      { lessonNotes: { some: { teacherId: userId } } },
      { progressUpdates: { some: { teacherId: userId } } },
    ],
  };
}
