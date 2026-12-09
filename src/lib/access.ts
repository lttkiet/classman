import type { CenterRole } from "@prisma/client";
import type { ResourceName } from "@/lib/validation";

const managerRoles: CenterRole[] = ["OWNER", "MANAGER"];

export function isManager(role: CenterRole) {
  return managerRoles.includes(role);
}

export function canCreateResource(role: CenterRole, resource: ResourceName) {
  if (isManager(role)) return true;
  return ["sessions", "notes", "progress", "learners", "groups", "assignments", "lessons"].includes(resource);
}

export function canUpdateResource(role: CenterRole, resource: ResourceName) {
  if (isManager(role)) return true;
  return resource !== "grades";
}

export function canDeleteResource(role: CenterRole) {
  return isManager(role) || role === "TEACHER";
}

export function canSeeAllCenterRecords(role: CenterRole) {
  return isManager(role);
}

export function canManageClass(role: CenterRole, userId: string, mainTeacherId: string | null | undefined) {
  return isManager(role) || mainTeacherId === userId;
}
