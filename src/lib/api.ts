import { CenterRole } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { validationError } from "@/lib/http";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { canCreateResource, canDeleteResource, canManageClass, canSeeAllCenterRecords, canUpdateResource, isManager } from "@/lib/access";
import { learnerAccessWhere, groupAccessWhere } from "@/lib/access-scope";
import { ResourceName, resourceSchemas } from "@/lib/validation";
import { hasValidSessionWindow, teacherCompletionUpdate } from "@/lib/scope-rules";
import { paginated, parsePagination, readDateParam, readEnumParam, readStringParam } from "@/lib/pagination";

type Filter = Record<string, unknown>;
type Delegate = {
  findMany(args: Filter): Promise<unknown[]>;
  findFirst(args: Filter): Promise<unknown>;
  create(args: Filter): Promise<unknown>;
  update(args: Filter): Promise<unknown>;
  delete(args: Filter): Promise<unknown>;
  count(args: Filter): Promise<number>;
};

const delegates: Record<ResourceName, Delegate> = {
  grades: db.grade as unknown as Delegate,
  learners: db.learner as unknown as Delegate,
  groups: db.teachingGroup as unknown as Delegate,
  sessions: db.teachingSession as unknown as Delegate,
  lessons: db.lesson as unknown as Delegate,
  notes: db.lessonNote as unknown as Delegate,
  assignments: db.assignment as unknown as Delegate,
  progress: db.progressUpdate as unknown as Delegate,
};

function parseOptionalDateInput(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00.000Z`) : new Date(text);
}

function normalizeGroupPeriod(data: Record<string, unknown>, existingStart?: Date | null, existingEnd?: Date | null) {
  const nextStart = parseOptionalDateInput(data.startDate);
  const nextEnd = parseOptionalDateInput(data.endDate);
  if (nextStart !== undefined) data.startDate = nextStart;
  if (nextEnd !== undefined) data.endDate = nextEnd;
  const effectiveStart = nextStart !== undefined ? nextStart : existingStart ?? null;
  const effectiveEnd = nextEnd !== undefined ? nextEnd : existingEnd ?? null;
  if (effectiveStart && effectiveEnd && effectiveEnd < effectiveStart) {
    throw new WorkspaceError("Class end date must be on or after the start date.", 422);
  }
}

function teacherScope(resource: ResourceName, userId: string): Filter {
  switch (resource) {
    case "grades":
      return { classes: { some: groupAccessWhere(userId) } };
    case "learners":
      return learnerAccessWhere(userId);
    case "sessions":
      return { OR: [{ teacherId: userId }, { covers: { some: { teacherId: userId } } }] };
    case "notes":
    case "progress":
      // Teachers can always read their own notes/progress; other teachers'
      // records are visible only when explicitly shared for an assigned learner.
      return { OR: [{ teacherId: userId }, { visibility: "SHARED", learner: learnerAccessWhere(userId) }] };
    case "assignments":
      return { OR: [{ learner: learnerAccessWhere(userId) }, { group: groupAccessWhere(userId) }, { targets: { some: { learner: learnerAccessWhere(userId) } } }] };
    case "groups":
      return groupAccessWhere(userId);
    case "lessons":
      return {
        OR: [
          { group: groupAccessWhere(userId) },
          { grade: { classes: { some: groupAccessWhere(userId) } } },
          // General lesson-library templates without a class or grade are shared.
          { groupId: null, gradeId: null },
        ],
      };
  }
}

const learnerSummarySelect = { id: true, name: true, level: true, status: true } as const;

const recordStatuses = ["ACTIVE", "ARCHIVED"] as const;
const sessionStatuses = ["SCHEDULED", "COMPLETED", "CANCELLED"] as const;
const assignmentStatuses = ["ASSIGNED", "COMPLETED", "NEEDS_REVIEW"] as const;
const visibilityValues = ["PRIVATE", "SHARED"] as const;

function resourceFilters(resource: ResourceName, request: Request | undefined): Filter[] {
  const filters: Filter[] = [];
  const q = readStringParam(request, "q", 80);
  const addSearch = (...fields: string[]) => {
    if (!q) return;
    filters.push({
      OR: fields.map((field) => ({ [field]: { contains: q, mode: "insensitive" } })),
    });
  };
  const addEnum = (field: string, allowed: readonly string[]) => {
    const value = readEnumParam(request, field, allowed);
    if (value) filters.push({ [field]: value });
  };
  const addString = (field: string, maxLength = 120) => {
    const value = readStringParam(request, field, maxLength);
    if (value) filters.push({ [field]: value });
  };
  switch (resource) {
    case "grades":
      addSearch("name", "description");
      addEnum("status", recordStatuses);
      break;
    case "learners":
      addSearch("name", "email", "phone");
      addEnum("status", recordStatuses);
      addString("assignedTeacherId");
      {
        const groupId = readStringParam(request, "groupId", 80);
        if (groupId) {
          filters.push({
            OR: [
              { groupLinks: { some: { groupId } } },
              { enrolments: { some: { groupId, status: "ACTIVE" } } },
            ],
          });
        }
      }
      break;
    case "groups":
      addSearch("name", "subject", "level");
      addEnum("status", recordStatuses);
      addString("gradeId");
      addString("mainTeacherId");
      break;
    case "sessions":
      addSearch("title", "location");
      addEnum("status", sessionStatuses);
      addString("teacherId");
      addString("groupId");
      {
        const from = readDateParam(request, "from");
        const to = readDateParam(request, "to");
        if (from) filters.push({ startsAt: { gte: from } });
        if (to) filters.push({ startsAt: { lte: to } });
        const learnerId = readStringParam(request, "learnerId", 80);
        if (learnerId) filters.push({ OR: [{ learnerId }, { participants: { some: { learnerId } } }] });
      }
      break;
    case "lessons":
      addSearch("title", "subject", "content");
      addEnum("status", recordStatuses);
      addString("gradeId");
      addString("groupId");
      break;
    case "notes":
      addSearch("title", "content");
      addString("learnerId");
      addString("sessionId");
      addString("teacherId");
      addEnum("visibility", visibilityValues);
      break;
    case "progress":
      addSearch("subject", "metric", "note");
      addString("learnerId");
      addString("sessionId");
      addString("teacherId");
      addEnum("visibility", visibilityValues);
      break;
    case "assignments":
      addSearch("title", "description");
      addEnum("status", assignmentStatuses);
      addString("learnerId");
      addString("groupId");
      break;
  }
  return filters;
}

export async function listResource(
  ctx: WorkspaceContext,
  resource: ResourceName,
  request?: Request,
) {
  const filters = resourceFilters(resource, request);
  if (!canSeeAllCenterRecords(ctx.membership.role)) filters.push(teacherScope(resource, ctx.user.id));
  const where: Filter = {
    centerId: ctx.center.id,
    ...(filters.length ? { AND: filters } : {}),
  };

  let include: Record<string, unknown> | undefined = undefined;

  switch (resource) {
    case "grades":
      include = { classes: { where: ctx.membership.role === "TEACHER" ? groupAccessWhere(ctx.user.id) : undefined } };
      break;
    case "learners":
      include = {
        assignedTeacher: { select: { id: true, name: true } },
        groupLinks: { include: { group: { include: { grade: true } } } },
        enrolments: { where: { status: "ACTIVE" }, include: { group: { select: { id: true, name: true } }, teacher: { select: { id: true, name: true } }, tuitionPlan: true } },
        parentContacts: true,
        charges: { where: { status: { not: "CANCELLED" } }, select: { id: true, amount: true, dueAt: true, status: true } },
        creditEntries: { select: { kind: true, remaining: true } },
      };
      break;
    case "groups":
      include = {
        grade: true,
        mainTeacher: { select: { id: true, name: true } },
        learners: {
          where: ctx.membership.role === "TEACHER" ? { learner: learnerAccessWhere(ctx.user.id) } : undefined,
          include: { learner: { select: learnerSummarySelect } },
        },
        enrolments: {
          where: { status: "ACTIVE", ...(ctx.membership.role === "TEACHER" ? { learner: learnerAccessWhere(ctx.user.id) } : {}) },
          include: { learner: { select: learnerSummarySelect }, tuitionPlan: true },
        },
        schedulePatterns: true,
        sessions: { where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 8 },
      };
      break;
    case "sessions":
      include = {
        learner: { select: learnerSummarySelect },
        group: { select: { id: true, name: true, subject: true } },
        teacher: { select: { id: true, name: true } },
        participants: { include: { learner: { select: { id: true, name: true } } } },
        covers: { include: { teacher: { select: { id: true, name: true } } } },
        materials: true,
      };
      break;
    case "notes":
      include = {
        learner: { select: learnerSummarySelect },
        session: { select: { id: true, title: true, startsAt: true } },
        teacher: { select: { id: true, name: true } },
      };
      break;
    case "progress":
      include = { learner: { select: learnerSummarySelect }, teacher: { select: { id: true, name: true } } };
      break;
    case "assignments":
      include = { learner: { select: learnerSummarySelect }, group: true, targets: { include: { learner: { select: { id: true, name: true } } } } };
      break;
    case "lessons":
      include = {
        grade: { select: { id: true, name: true } },
        group: { select: { id: true, name: true } },
      };
      break;
  }

  const orderBy = resource === "sessions" ? { startsAt: "asc" } : { createdAt: "desc" };
  const pagination = parsePagination(request, { defaultPageSize: 100, maxPageSize: 200 });
  const [rows, total] = await Promise.all([
    delegates[resource].findMany({
      where,
      orderBy,
      include,
      skip: pagination.skip,
      take: pagination.take,
    }),
    delegates[resource].count({ where }),
  ]);
  return paginated(rows, total, pagination);
}

export async function createResource(ctx: WorkspaceContext, resource: ResourceName, input: unknown) {
  if (!canCreateResource(ctx.membership.role, resource)) {
    throw new WorkspaceError("You do not have permission to create this record.", 403);
  }
  const parsed = resourceSchemas[resource].safeParse(input);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const data = { ...parsed.data } as Record<string, unknown>;

  if (resource === "sessions" && !hasValidSessionWindow(data.startsAt, data.endsAt)) {
    throw new WorkspaceError("End time must be after start time.", 422);
  }

  if (resource === "learners") {
    if (ctx.membership.role === "TEACHER") data.assignedTeacherId = ctx.user.id;
    if (data.assignedTeacherId) await requireMember(ctx, String(data.assignedTeacherId));
    const groupId = data.groupId ? String(data.groupId) : "";
    if (!groupId) throw new WorkspaceError("A student must belong to at least one class.", 422);
    await requireGroup(ctx, groupId);
    const group = await db.teachingGroup.findFirst({
      where: { id: groupId, centerId: ctx.center.id },
      select: { id: true, mainTeacherId: true },
    });
    if (!group) throw new WorkspaceError("Class not found.", 404);
    delete data.groupId;
    return db.$transaction(async (tx) => {
      const learner = await tx.learner.create({ data: { ...data, centerId: ctx.center.id } as never });
      await tx.groupLearner.create({ data: { groupId: group.id, learnerId: learner.id } });
      await tx.enrolment.create({
        data: {
          centerId: ctx.center.id,
          learnerId: learner.id,
          groupId: group.id,
          teacherId: group.mainTeacherId ?? (data.assignedTeacherId ? String(data.assignedTeacherId) : ctx.user.id),
          status: "ACTIVE",
        },
      });
      return learner;
    });
  }

  if (resource === "groups") {
    if (ctx.membership.role === "TEACHER") data.mainTeacherId = ctx.user.id;
    else if (!data.mainTeacherId) data.mainTeacherId = ctx.user.id;
    if (data.mainTeacherId) await requireMember(ctx, String(data.mainTeacherId));
    if (data.gradeId) await requireGrade(ctx, String(data.gradeId));
    normalizeGroupPeriod(data);
  }

  if (resource === "sessions") {
    const teacherId = ctx.membership.role === "TEACHER" ? ctx.user.id : String(data.teacherId ?? "");
    if (!teacherId) throw new WorkspaceError("Choose a teacher from this center.", 422);
    await requireMember(ctx, teacherId);
    data.teacherId = teacherId;
    if (data.groupId) await requireAnyGroup(ctx, String(data.groupId));
    if (data.learnerId) await requireAnyLearner(ctx, String(data.learnerId));

    const selectedIds = Array.isArray(data.learnerIds) ? (data.learnerIds as string[]) : [];
    if (data.learnerId && !selectedIds.includes(String(data.learnerId))) selectedIds.push(String(data.learnerId));
    if (!selectedIds.length && data.groupId) {
      const members = await db.enrolment.findMany({ where: { groupId: String(data.groupId), status: "ACTIVE" }, select: { learnerId: true } });
      selectedIds.push(...members.map((member) => member.learnerId));
    }
    for (const learnerId of selectedIds) await requireAnyLearner(ctx, learnerId);
    if (data.makeUpForId) {
      const missed = await db.teachingSession.findFirst({
        where: { id: String(data.makeUpForId), centerId: ctx.center.id },
        select: { id: true },
      });
      if (!missed) throw new WorkspaceError("Referenced missed session not found in this center.", 404);
    }
    delete data.learnerIds;
    const startsAt = new Date(String(data.startsAt));
    const endsAt = new Date(String(data.endsAt));
    const overlap = await db.teachingSession.count({
      where: {
        centerId: ctx.center.id,
        teacherId,
        status: { not: "CANCELLED" },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
    });
    if (overlap > 0) throw new WorkspaceError("This teacher already has an overlapping session.", 409);

    const created = await db.teachingSession.create({
      data: {
        ...data,
        centerId: ctx.center.id,
        participants: { create: selectedIds.map((learnerId) => ({ centerId: ctx.center.id, learnerId })) },
      } as never,
      include: { participants: { include: { learner: true } }, covers: true },
    });
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TeachingSession",
      entityId: created.id,
      action: "session.created",
      after: { title: created.title, startsAt: created.startsAt, endsAt: created.endsAt, teacherId, participants: selectedIds.length },
    });
    return created;
  }

  if (resource === "notes" || resource === "progress") {
    data.teacherId = ctx.user.id;
    await requireLearner(ctx, String(data.learnerId));
    if (data.sessionId === "") data.sessionId = null;
    if (data.sessionId) await requireSessionForLearner(ctx, String(data.sessionId), String(data.learnerId));
  }

  if (resource === "assignments") {
    const selectedIds = Array.isArray(data.learnerIds) ? (data.learnerIds as string[]) : [];
    if (data.learnerId && !selectedIds.includes(String(data.learnerId))) selectedIds.push(String(data.learnerId));
    if (data.groupId) await requireGroup(ctx, String(data.groupId));
    if (ctx.membership.role === "TEACHER") {
      if (data.groupId && !(await teacherCanManageGroup(ctx, String(data.groupId)))) throw new WorkspaceError("This class is not assigned to you.", 403);
      for (const learnerId of selectedIds) await requireLearner(ctx, learnerId);
    }
    if (!selectedIds.length && data.groupId) {
      const members = await db.enrolment.findMany({ where: { groupId: String(data.groupId), status: "ACTIVE" }, select: { learnerId: true } });
      selectedIds.push(...members.map((member) => member.learnerId));
    }
    delete data.learnerIds;
    data.completedAt = data.status === "COMPLETED" ? data.completedAt ?? new Date() : null;
    return db.assignment.create({
      data: {
        ...data,
        centerId: ctx.center.id,
        targets: { create: selectedIds.map((learnerId) => ({ learnerId, status: (data.status as "ASSIGNED" | "COMPLETED" | "NEEDS_REVIEW") ?? "ASSIGNED", completedAt: data.status === "COMPLETED" ? new Date() : null })) },
      } as never,
      include: { targets: { include: { learner: true } } },
    });
  }

  if (resource === "lessons") {
    if (data.gradeId === "") data.gradeId = null;
    if (data.groupId === "") data.groupId = null;
    if (data.gradeId) await requireGrade(ctx, String(data.gradeId));
    if (data.groupId) await requireAnyGroup(ctx, String(data.groupId));
  }

  return delegates[resource].create({ data: { ...data, centerId: ctx.center.id } });
}

export async function getResource(ctx: WorkspaceContext, resource: ResourceName, id: string) {
  const row = await delegates[resource].findFirst({ where: { id, centerId: ctx.center.id, ...scopeFor(ctx, resource) } });
  if (!row) throw new WorkspaceError("Record not found.", 404);
  return row;
}

export async function updateResource(ctx: WorkspaceContext, resource: ResourceName, id: string, input: unknown) {
  const current = await getResource(ctx, resource, id) as Record<string, unknown>;
  if (!canUpdateResource(ctx.membership.role, resource)) throw new WorkspaceError("You do not have permission to update this record.", 403);
  if (resource === "grades" && ctx.membership.role === "TEACHER") throw new WorkspaceError("Managers are required to update grades.", 403);

  const parsed = resourceSchemas[resource].partial().safeParse(input);
  if (!parsed.success) throw validationError(parsed.error.issues);
  const data = { ...parsed.data } as Record<string, unknown>;
  delete data.centerId;

  if (resource === "groups" && ctx.membership.role === "TEACHER") {
    if (!canManageClass(ctx.membership.role, ctx.user.id, current.mainTeacherId as string | null)) throw new WorkspaceError("This class is not assigned to you.", 403);
    delete data.mainTeacherId;
  }
  if (resource === "groups") {
    if (data.mainTeacherId) await requireMember(ctx, String(data.mainTeacherId));
    if (data.gradeId) await requireGrade(ctx, String(data.gradeId));
    normalizeGroupPeriod(data, current.startDate as Date | null | undefined, current.endDate as Date | null | undefined);
  }
  if (resource === "lessons") {
    if (data.gradeId === "") data.gradeId = null;
    if (data.groupId === "") data.groupId = null;
    if (data.gradeId) await requireGrade(ctx, String(data.gradeId));
    if (data.groupId) await requireAnyGroup(ctx, String(data.groupId));
  }

  if ((resource === "notes" || resource === "progress") && ctx.membership.role === "TEACHER" && current.teacherId !== ctx.user.id) {
    throw new WorkspaceError("You can only update your own records.", 403);
  }

  if (resource === "assignments") {
    if (data.groupId) await requireGroup(ctx, String(data.groupId));
    if (data.learnerId) await requireLearner(ctx, String(data.learnerId));
    if (ctx.membership.role === "TEACHER") {
      const completion = teacherCompletionUpdate(data);
      if (!completion && Object.keys(data).length) {
        // Teachers may edit homework they created, but only completion fields here.
        const assignment = current as { learnerId?: string | null; groupId?: string | null };
        const owns = (!assignment.groupId && assignment.learnerId && await teacherCanAccessLearner(ctx, assignment.learnerId))
          || (assignment.groupId && await teacherCanManageGroup(ctx, assignment.groupId));
        if (!owns) throw new WorkspaceError("You can only update completion for this assignment.", 403);
      }
    }
    if (data.status !== undefined) data.completedAt = data.status === "COMPLETED" ? data.completedAt ?? new Date() : null;
  }

  if (resource === "learners") {
    if (ctx.membership.role === "TEACHER") delete data.assignedTeacherId;
    if (data.assignedTeacherId) await requireMember(ctx, String(data.assignedTeacherId));
  }

  if (resource === "notes" || resource === "progress") {
    if (data.sessionId === "") data.sessionId = null;
    const sessionId = data.sessionId === undefined ? current.sessionId : data.sessionId;
    const learnerId = data.learnerId === undefined ? current.learnerId : data.learnerId;
    if (data.learnerId !== undefined) await requireLearner(ctx, String(learnerId));
    if (sessionId) await requireSessionForLearner(ctx, String(sessionId), String(learnerId));
  }

  return delegates[resource].update({ where: { id }, data });
}

export async function deleteResource(ctx: WorkspaceContext, resource: ResourceName, id: string) {
  const current = await getResource(ctx, resource, id) as Record<string, unknown>;
  if (!canDeleteResource(ctx.membership.role)) throw new WorkspaceError("You do not have permission to delete records.", 403);
  if (resource === "grades" && ctx.membership.role === "TEACHER") throw new WorkspaceError("Managers are required to delete grades.", 403);
  if (ctx.membership.role === "TEACHER") {
    if (resource === "groups" && !canManageClass(ctx.membership.role, ctx.user.id, current.mainTeacherId as string | null)) throw new WorkspaceError("This class is not assigned to you.", 403);
    if ((resource === "notes" || resource === "progress") && current.teacherId !== ctx.user.id) throw new WorkspaceError("You can only delete your own records.", 403);
  }
  if (resource === "groups") {
    return db.$transaction(async (tx) => {
      await tx.libraryDocument.updateMany({ where: { centerId: ctx.center.id, scope: "CLASS", groupId: id }, data: { scope: "COMMON", groupId: null } });
      return tx.teachingGroup.delete({ where: { id } });
    });
  }
  if (resource === "grades" && await db.teachingGroup.count({ where: { centerId: ctx.center.id, gradeId: id } })) {
    throw new WorkspaceError("Move or delete this grade's classes before deleting the grade.", 409);
  }
  if (resource === "grades") {
    return db.$transaction(async (tx) => {
      await tx.libraryDocument.updateMany({ where: { centerId: ctx.center.id, scope: "GRADE", gradeId: id }, data: { scope: "COMMON", gradeId: null } });
      return tx.grade.delete({ where: { id } });
    });
  }
  if (resource === "learners") {
    return db.$transaction(async (tx) => {
      await recordAudit({
        centerId: ctx.center.id,
        actorId: ctx.user.id,
        entityType: "Learner",
        entityId: id,
        action: "learner.deleted",
        before: { name: current.name, status: current.status },
      }, tx);
      return tx.learner.delete({ where: { id } });
    });
  }
  return delegates[resource].delete({ where: { id } });
}

async function requireGrade(ctx: WorkspaceContext, gradeId: string) {
  const grade = await db.grade.findFirst({ where: { id: gradeId, centerId: ctx.center.id, status: "ACTIVE" } });
  if (!grade) throw new WorkspaceError("Choose an active grade from this center.", 422);
}

export async function requireMember(ctx: WorkspaceContext, userId: string, role?: CenterRole) {
  const member = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId } });
  if (!member || (role && member.role !== role)) {
    throw new WorkspaceError(role === "TEACHER" ? "Choose a teacher from this center." : "Choose a staff member from this center.", 422);
  }
}

async function requireSessionForLearner(ctx: WorkspaceContext, sessionId: string, learnerId: string) {
  if (!sessionId) return;
  const session = await db.teachingSession.findFirst({
    where: { id: sessionId, centerId: ctx.center.id, ...(ctx.membership.role === "TEACHER" ? { OR: [{ teacherId: ctx.user.id }, { covers: { some: { teacherId: ctx.user.id } } }] } : {}) },
    select: { learnerId: true, groupId: true, participants: { select: { learnerId: true } } },
  });
  if (!session) throw new WorkspaceError("Session not found in this center.", 404);
  if (session.learnerId === learnerId) return;
  if (session.participants.some((participant) => participant.learnerId === learnerId)) return;
  if (session.groupId && await db.groupLearner.findUnique({ where: { groupId_learnerId: { groupId: session.groupId, learnerId } }, select: { groupId: true } })) return;
  throw new WorkspaceError("The session does not include this student.", 422);
}

export async function teacherCanAccessLearner(ctx: WorkspaceContext, learnerId: string) {
  if (isManager(ctx.membership.role)) return true;
  const learner = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id } });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
  if (learner.assignedTeacherId === ctx.user.id) return true;
  const alternate = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id, ...learnerAccessWhere(ctx.user.id) }, select: { id: true } });
  return Boolean(alternate);
}

export async function requireAssignedLearner(ctx: WorkspaceContext, learnerId: string) {
  if (!(await teacherCanAccessLearner(ctx, learnerId))) throw new WorkspaceError("This student is not assigned to you.", 403);
}

async function requireAnyLearner(ctx: WorkspaceContext, learnerId: string) {
  const learner = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id, status: "ACTIVE" }, select: { id: true } });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
}

async function requireAnyGroup(ctx: WorkspaceContext, groupId: string) {
  const group = await db.teachingGroup.findFirst({ where: { id: groupId, centerId: ctx.center.id, status: "ACTIVE" }, select: { id: true } });
  if (!group) throw new WorkspaceError("Class not found in this center.", 404);
}

async function requireLearner(ctx: WorkspaceContext, learnerId: string) {
  const learner = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id } });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
  if (ctx.membership.role === "TEACHER" && !(await teacherCanAccessLearner(ctx, learnerId))) throw new WorkspaceError("This student is not assigned to you.", 403);
}

export async function teacherCanManageGroup(ctx: WorkspaceContext, groupId: string) {
  if (isManager(ctx.membership.role)) return true;
  const group = await db.teachingGroup.findFirst({ where: { id: groupId, centerId: ctx.center.id } });
  if (!group) throw new WorkspaceError("Class not found in this center.", 404);
  return canManageClass(ctx.membership.role, ctx.user.id, group.mainTeacherId);
}

async function requireGroup(ctx: WorkspaceContext, groupId: string) {
  const group = await db.teachingGroup.findFirst({ where: { id: groupId, centerId: ctx.center.id } });
  if (!group) throw new WorkspaceError("Class not found in this center.", 404);
  if (ctx.membership.role === "TEACHER") {
    const visible = await db.teachingGroup.findFirst({ where: { id: groupId, centerId: ctx.center.id, ...groupAccessWhere(ctx.user.id) }, select: { id: true } });
    if (!visible) throw new WorkspaceError("This class is not assigned to you.", 403);
  }
}

function scopeFor(ctx: WorkspaceContext, resource: ResourceName): Filter {
  return ctx.membership.role === "TEACHER" ? teacherScope(resource, ctx.user.id) : {};
}

export async function updateCenterRole(ctx: WorkspaceContext, userId: string, role: CenterRole) {
  if (!isManager(ctx.membership.role)) throw new WorkspaceError("Managers are required to manage staff.", 403);
  const target = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId } });
  if (!target) throw new WorkspaceError("Staff member not found.", 404);
  if (target.role === "OWNER") throw new WorkspaceError("The owner role cannot be changed here.", 403);
  if (target.role === "MANAGER" && role !== "MANAGER") {
    const managers = await db.membership.count({ where: { centerId: ctx.center.id, role: { in: ["OWNER", "MANAGER"] } } });
    if (managers <= 1) throw new WorkspaceError("A workspace must keep at least one manager.", 409);
  }
  const updated = await db.membership.update({ where: { id: target.id }, data: { role } });
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Membership", entityId: target.id, action: "staff.role_changed", before: { role: target.role }, after: { role } });
  return updated;
}

export async function centerStaff(ctx: WorkspaceContext) {
  if (!isManager(ctx.membership.role)) throw new WorkspaceError("Managers are required to view staff.", 403);
  return db.membership.findMany({ where: { centerId: ctx.center.id }, include: { user: { select: { id: true, name: true, email: true, emailVerified: true } } }, orderBy: { createdAt: "asc" } });
}

export async function removeStaff(ctx: WorkspaceContext, userId: string) {
  if (!isManager(ctx.membership.role)) throw new WorkspaceError("Managers are required to manage staff.", 403);
  const target = await db.membership.findFirst({ where: { centerId: ctx.center.id, userId }, include: { user: { select: { email: true } } } });
  if (!target) throw new WorkspaceError("Staff member not found.", 404);
  if (target.role === "OWNER" || target.userId === ctx.user.id) throw new WorkspaceError("The owner cannot be removed.", 403);
  if (target.role === "MANAGER") {
    const managers = await db.membership.count({ where: { centerId: ctx.center.id, role: { in: ["OWNER", "MANAGER"] } } });
    if (managers <= 1) throw new WorkspaceError("A workspace must keep at least one manager.", 409);
  }
  await recordAudit({ centerId: ctx.center.id, actorId: ctx.user.id, entityType: "Membership", entityId: target.id, action: "staff.deactivated", before: { role: target.role, email: target.user.email } });
  await db.$transaction(async (tx) => {
    await tx.invitation.deleteMany({ where: { centerId: ctx.center.id, email: { equals: target.user.email, mode: "insensitive" }, acceptedAt: null } });
    await tx.membership.delete({ where: { id: target.id } });
  });
}

export async function addGroupLearner(ctx: WorkspaceContext, groupId: string, learnerId: string) {
  if (!(await teacherCanManageGroup(ctx, groupId))) throw new WorkspaceError("Managers are required to manage class rosters.", 403);
  await requireGroup(ctx, groupId);
  const learner = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id, status: "ACTIVE" } });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
  const group = await db.teachingGroup.findFirst({ where: { id: groupId, centerId: ctx.center.id }, select: { subject: true, level: true, mainTeacherId: true } });
  return db.$transaction(async (tx) => {
    const link = await tx.groupLearner.upsert({ where: { groupId_learnerId: { groupId, learnerId } }, create: { groupId, learnerId }, update: {} });
    const existing = await tx.enrolment.findFirst({ where: { centerId: ctx.center.id, learnerId, groupId, status: "ACTIVE" } });
    if (!existing) await tx.enrolment.create({ data: { centerId: ctx.center.id, learnerId, groupId, teacherId: group?.mainTeacherId ?? ctx.user.id, subject: group?.subject ?? null, level: group?.level ?? null, createdById: ctx.user.id } });
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TeachingGroup",
      entityId: groupId,
      action: "group.learner_added",
      after: { learnerId, learnerName: learner.name },
    }, tx);
    return link;
  });
}

export async function removeGroupLearner(ctx: WorkspaceContext, groupId: string, learnerId: string) {
  if (!(await teacherCanManageGroup(ctx, groupId))) throw new WorkspaceError("Managers are required to manage class rosters.", 403);
  await requireGroup(ctx, groupId);
  const learner = await db.learner.findFirst({ where: { id: learnerId, centerId: ctx.center.id }, select: { id: true, name: true } });
  if (!learner) throw new WorkspaceError("Student not found in this center.", 404);
  const [otherClassEnrolments, otherGroupLinks] = await Promise.all([
    db.enrolment.count({
      where: {
        centerId: ctx.center.id,
        learnerId,
        status: "ACTIVE",
        AND: [{ groupId: { not: null } }, { groupId: { not: groupId } }],
      },
    }),
    db.groupLearner.count({ where: { learnerId, groupId: { not: groupId } } }),
  ]);
  if (otherClassEnrolments === 0 && otherGroupLinks === 0) {
    throw new WorkspaceError("A student must belong to at least one class.", 422);
  }
  await db.$transaction(async (tx) => {
    await tx.groupLearner.deleteMany({ where: { groupId, learnerId } });
    await tx.enrolment.updateMany({ where: { centerId: ctx.center.id, groupId, learnerId, status: "ACTIVE" }, data: { status: "ARCHIVED", endDate: new Date() } });
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "TeachingGroup",
      entityId: groupId,
      action: "group.learner_removed",
      before: { learnerId, learnerName: learner.name },
    }, tx);
  });
}

export async function validateInvitation(ctx: WorkspaceContext, tokenHash: string) {
  return db.invitation.findFirst({ where: { centerId: ctx.center.id, tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
}

export async function assertCanManage(ctx: WorkspaceContext) {
  if (isManager(ctx.membership.role)) return;
  const managers = await db.membership.count({ where: { centerId: ctx.center.id, role: { in: ["OWNER", "MANAGER"] } } });
  if (managers > 0) throw new WorkspaceError("Only managers can invite staff once a manager exists.", 403);
}
