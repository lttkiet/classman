import type { ResourceName } from "@/lib/validation";

/**
 * Explicit allowlist for the catch-all `/api/v1/[resource]` routes.
 *
 * Only these Prisma delegates are reachable through generic CRUD. Internal
 * tables (User, Session, Account, Verification, AuditEvent, Invitation,
 * IdempotencyKey, ...) are deliberately absent and can never be selected by
 * sending a crafted resource segment.
 */
export const RESOURCE_MODELS = {
  grades: "Grade",
  learners: "Learner",
  groups: "TeachingGroup",
  sessions: "TeachingSession",
  lessons: "Lesson",
  notes: "LessonNote",
  assignments: "Assignment",
  progress: "ProgressUpdate",
} as const satisfies Record<ResourceName, string>;

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";
export type RouteKind = "collection" | "item";

const collectionMethods = ["GET", "POST"] as const;
const itemMethods = ["GET", "PATCH", "DELETE"] as const;

/**
 * Explicit HTTP method allowlist per resource and route kind. Adding a model
 * to RESOURCE_MODELS does not automatically expose every verb; the method
 * lists below are the contract enforced by the route handlers.
 */
export const RESOURCE_METHODS: Record<
  ResourceName,
  Record<RouteKind, readonly HttpMethod[]>
> = {
  grades: { collection: collectionMethods, item: itemMethods },
  learners: { collection: collectionMethods, item: itemMethods },
  groups: { collection: collectionMethods, item: itemMethods },
  sessions: { collection: collectionMethods, item: itemMethods },
  lessons: { collection: collectionMethods, item: itemMethods },
  notes: { collection: collectionMethods, item: itemMethods },
  assignments: { collection: collectionMethods, item: itemMethods },
  progress: { collection: collectionMethods, item: itemMethods },
};

export const RESOURCE_ALIASES: Record<string, ResourceName> = {
  students: "learners",
  classes: "groups",
  homework: "assignments",
};

export function resolveResourceName(value: string): ResourceName | null {
  if (Object.hasOwn(RESOURCE_MODELS, value)) return value as ResourceName;
  return RESOURCE_ALIASES[value] ?? null;
}

export function isResourceName(value: string): value is ResourceName {
  return Object.hasOwn(RESOURCE_MODELS, value);
}

export function resourceMethodAllowed(
  resource: ResourceName,
  kind: RouteKind,
  method: HttpMethod,
) {
  return RESOURCE_METHODS[resource][kind].includes(method);
}

export function allowedResourceMethods(resource: ResourceName, kind: RouteKind) {
  return RESOURCE_METHODS[resource][kind].join(", ");
}
