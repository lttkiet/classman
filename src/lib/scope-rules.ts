import type { Prisma } from "@prisma/client";

export function groupRosterWhere(role: string, userId: string): Prisma.GroupLearnerWhereInput {
  // Keep this module dependency-free so it can be unit tested directly. The
  // shape mirrors learnerAccessWhere: the legacy assigned teacher plus any
  // active enrolment taught directly or through the class main teacher.
  return role === "TEACHER"
    ? {
        learner: {
          OR: [
            { assignedTeacherId: userId },
            { enrolments: { some: { status: "ACTIVE", OR: [{ teacherId: userId }, { group: { mainTeacherId: userId } }] } } },
          ],
        },
      }
    : {};
}

export function hasExactlyOneTarget(learnerId: unknown, groupId: unknown) {
  return Boolean(learnerId) !== Boolean(groupId);
}

export function hasValidSessionWindow(startsAt: unknown, endsAt: unknown) {
  const start = new Date(String(startsAt)).getTime();
  const end = new Date(String(endsAt)).getTime();
  return Number.isFinite(start) && Number.isFinite(end) && end > start;
}

export function teacherCompletionUpdate(data: Record<string, unknown>, completedAt = new Date()): { status: "ASSIGNED" | "COMPLETED"; completedAt: Date | null } | null {
  if (Object.keys(data).some((key) => !["status", "completedAt"].includes(key))) return null;
  if (data.status !== "ASSIGNED" && data.status !== "COMPLETED") return null;
  return { status: data.status, completedAt: data.status === "COMPLETED" ? completedAt : null };
}

/**
 * Session state machine. Scheduled sessions may be completed or cancelled;
 * terminal states stay terminal so attendance and fee effects cannot be
 * silently applied twice or undone by a later PATCH.
 */
export function canTransitionSession(current: string, next: string) {
  if (current === next) return true;
  return current === "SCHEDULED" && (next === "COMPLETED" || next === "CANCELLED");
}
