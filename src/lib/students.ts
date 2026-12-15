import { db } from "@/lib/db";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { learnerAccessWhere, groupAccessWhere } from "@/lib/access-scope";

export async function getStudentDetail(ctx: WorkspaceContext, learnerId: string) {
  const learner = await db.learner.findFirst({
    where: { id: learnerId, centerId: ctx.center.id },
    include: {
      assignedTeacher: { select: { id: true, name: true } },
      enrolments: {
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        include: {
          group: { select: { id: true, name: true, subject: true, mainTeacher: { select: { id: true, name: true } } } },
          teacher: { select: { id: true, name: true } },
          tuitionPlan: true,
        },
      },
      groupLinks: {
        orderBy: { joinedAt: "asc" },
        include: { group: { select: { id: true, name: true, subject: true, mainTeacher: { select: { id: true, name: true } } } } },
      },
      parentContacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      charges: { orderBy: { createdAt: "desc" }, include: { allocations: { include: { payment: { select: { reversedAt: true } } } } } },
      creditEntries: { orderBy: { createdAt: "desc" } },
      payments: { where: { reversedAt: null }, orderBy: { recordedAt: "desc" }, include: { recordedBy: { select: { name: true } } } },
      assignmentTargets: { include: { assignment: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!learner) throw new WorkspaceError("Student not found.", 404);
  const manager = isManager(ctx.membership.role);
  const activeEnrolments = learner.enrolments.filter((enrolment) => enrolment.status === "ACTIVE");
  const current = manager || learner.assignedTeacherId === ctx.user.id
    || learner.groupLinks.some((link) => link.group.mainTeacher?.id === ctx.user.id)
    || activeEnrolments.some((enrolment) => enrolment.teacherId === ctx.user.id || enrolment.group?.mainTeacher?.id === ctx.user.id);

  const classMap = new Map<string, { id: string; name: string; subject: string | null; isGroup: boolean }>();
  for (const enrolment of activeEnrolments) {
    const id = enrolment.group?.id ?? enrolment.id;
    classMap.set(id, {
      id,
      name: enrolment.group?.name ?? enrolment.subject ?? "One-to-one",
      subject: enrolment.subject,
      isGroup: Boolean(enrolment.group),
    });
  }
  for (const link of learner.groupLinks) {
    classMap.set(link.group.id, { id: link.group.id, name: link.group.name, subject: link.group.subject, isGroup: true });
  }

  const authoredSessions = await db.teachingSession.findMany({
    where: {
      centerId: ctx.center.id,
      participants: { some: { learnerId } },
      status: { not: "CANCELLED" },
      ...(manager ? {} : {
        OR: [
          { teacherId: ctx.user.id },
          { participants: { some: { learnerId, markedById: ctx.user.id } } },
        ],
      }),
    },
    include: {
      participants: { where: { learnerId } },
      group: { select: { id: true, name: true } },
      teacher: { select: { id: true, name: true } },
    },
    orderBy: { startsAt: "desc" },
    take: 100,
  });

  const notes = await db.lessonNote.findMany({
    where: {
      centerId: ctx.center.id,
      learnerId,
      ...(manager ? {} : current ? { OR: [{ teacherId: ctx.user.id }, { visibility: "SHARED" }] } : { teacherId: ctx.user.id }),
    },
    include: { teacher: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const progress = await db.progressUpdate.findMany({
    where: {
      centerId: ctx.center.id,
      learnerId,
      ...(manager ? {} : current ? { OR: [{ teacherId: ctx.user.id }, { visibility: "SHARED" }] } : { teacherId: ctx.user.id }),
    },
    include: { teacher: { select: { id: true, name: true } } },
    orderBy: { recordedAt: "desc" },
    take: 100,
  });

  const messages = await db.message.findMany({
    where: {
      centerId: ctx.center.id,
      recipients: { some: { learnerId } },
      ...(manager ? {} : { OR: [{ authorId: ctx.user.id }, { recipients: { some: { learnerId, learner: learnerAccessWhere(ctx.user.id) } } }] }),
    },
    include: { author: { select: { name: true } }, recipients: { where: { learnerId }, include: { parentContact: { select: { name: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const due = learner.charges.reduce((total, charge) => {
    if (charge.status === "CANCELLED") return total;
    const paid = charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);
    return total + Math.max(0, charge.amount - paid);
  }, 0);
  const now = new Date();
  const usable = (entry: { expiresAt: Date | null }) => !entry.expiresAt || entry.expiresAt > now;
  const moneyCredit = learner.creditEntries.filter((entry) => entry.kind === "MONEY" && usable(entry)).reduce((sum, entry) => sum + entry.remaining, 0);
  const lessonCredit = learner.creditEntries.filter((entry) => entry.kind === "LESSON" && usable(entry)).reduce((sum, entry) => sum + entry.remaining, 0);

  return {
    access: current ? "FULL" : "HISTORY",
    canManage: current,
    learner: {
      id: learner.id,
      name: learner.name,
      level: current ? learner.level : null,
      goal: current ? learner.goal : null,
      notes: current ? learner.notes : null,
      email: current ? learner.email : null,
      phone: current ? learner.phone : null,
      status: learner.status,
      assignedTeacher: learner.assignedTeacher,
    },
    contacts: current ? learner.parentContacts : [],
    enrolments: current ? learner.enrolments : [],
    classes: current ? [...classMap.values()] : [],
    sessions: authoredSessions,
    notes,
    progress,
    assignments: current ? learner.assignmentTargets : [],
    messages: current ? messages : messages.filter((message) => message.authorId === ctx.user.id),
    fees: current ? {
      due,
      moneyCredit,
      lessonCredit,
      balance: due - Math.max(0, moneyCredit),
      charges: learner.charges,
      credits: learner.creditEntries,
      payments: learner.payments,
    } : null,
  };
}

export async function studentPicker(ctx: WorkspaceContext) {
  const manager = isManager(ctx.membership.role);
  const groups = await db.teachingGroup.findMany({
    where: { centerId: ctx.center.id, status: "ACTIVE" },
    include: {
      mainTeacher: { select: { id: true, name: true } },
      learners: {
        include: { learner: { select: { id: true, name: true, level: true } } },
        orderBy: { learner: { name: "asc" } },
      },
      enrolments: {
        where: { status: "ACTIVE" },
        include: { learner: { select: { id: true, name: true, level: true } } },
        orderBy: { learner: { name: "asc" } },
      },
    },
    orderBy: { name: "asc" },
  });
  const rows = groups.map((group) => {
    const isOwnGroup = manager || group.mainTeacherId === ctx.user.id || group.enrolments.some((enrolment) => enrolment.teacherId === ctx.user.id);
    const members = new Map<string, { id: string; name: string; className: string; level: string | null; isOwn: boolean }>();
    for (const link of group.learners) {
      members.set(link.learner.id, {
        id: link.learner.id,
        name: link.learner.name,
        className: group.name,
        level: link.learner.level,
        isOwn: isOwnGroup,
      });
    }
    for (const enrolment of group.enrolments) {
      if (members.has(enrolment.learner.id)) continue;
      members.set(enrolment.learner.id, {
        id: enrolment.learner.id,
        name: enrolment.learner.name,
        className: group.name,
        level: enrolment.learner.level,
        isOwn: manager || group.mainTeacherId === ctx.user.id || enrolment.teacherId === ctx.user.id,
      });
    }
    return {
      id: group.id,
      name: group.name,
      subject: group.subject,
      level: group.level,
      mainTeacher: group.mainTeacher,
      isOwn: isOwnGroup,
      students: [...members.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
  const oneToOne = manager
    ? await db.enrolment.findMany({
        where: { centerId: ctx.center.id, status: "ACTIVE", groupId: null },
        include: { learner: { select: { id: true, name: true, level: true } }, teacher: { select: { id: true, name: true } } },
      })
    : await db.enrolment.findMany({
        where: { centerId: ctx.center.id, status: "ACTIVE", groupId: null, teacherId: ctx.user.id },
        include: { learner: { select: { id: true, name: true, level: true } }, teacher: { select: { id: true, name: true } } },
      });
  const seen = new Set(rows.flatMap((group) => group.students.map((student) => student.id)));
  const extra = oneToOne
    .filter((enrolment) => !seen.has(enrolment.learner.id))
    .map((enrolment) => ({ id: enrolment.learner.id, name: enrolment.learner.name, className: enrolment.subject ?? "One-to-one", level: enrolment.learner.level, isOwn: manager || enrolment.teacherId === ctx.user.id }));
  return {
    groups: rows.sort((a, b) => Number(b.isOwn) - Number(a.isOwn) || a.name.localeCompare(b.name)),
    oneToOne: extra,
  };
}

export async function getClassDetail(ctx: WorkspaceContext, groupId: string) {
  const group = await db.teachingGroup.findFirst({
    where: { id: groupId, centerId: ctx.center.id },
    include: {
      grade: true,
      mainTeacher: { select: { id: true, name: true, email: true } },
      learners: {
        orderBy: { joinedAt: "asc" },
        include: { learner: { select: { id: true, name: true, level: true } } },
      },
      enrolments: {
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        include: { learner: true, teacher: { select: { id: true, name: true } }, tuitionPlan: true },
      },
      schedulePatterns: { include: { exceptions: true } },
      sessions: {
        orderBy: { startsAt: "asc" },
        where: { startsAt: { gte: new Date(Date.now() - 7 * 86400000) } },
        take: 30,
        include: { teacher: { select: { id: true, name: true } }, participants: { include: { learner: { select: { id: true, name: true } } } }, covers: { include: { teacher: { select: { id: true, name: true } } } } },
      },
      materials: { orderBy: { createdAt: "desc" } },
      documents: { where: { scope: "CLASS" }, select: { id: true, title: true, fileName: true, contentType: true, size: true, createdAt: true } },
    },
  });
  if (!group) throw new WorkspaceError("Class not found.", 404);
  const manager = isManager(ctx.membership.role);
  const canManage = manager || group.mainTeacherId === ctx.user.id;
  if (!canManage) {
    // Co-teachers and teachers with an active enrolment in the class may open
    // it, but only the main teacher or a manager can change its settings.
    const visible = await db.teachingGroup.findFirst({
      where: { id: groupId, centerId: ctx.center.id, ...groupAccessWhere(ctx.user.id) },
      select: { id: true },
    });
    if (!visible) throw new WorkspaceError("Only the class main teacher, a class teacher, or a manager can open this class.", 403);
  }
  const gradeDocuments = group.gradeId
    ? await db.libraryDocument.findMany({
        where: { centerId: ctx.center.id, scope: "GRADE", gradeId: group.gradeId },
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, fileName: true, contentType: true, size: true, createdAt: true },
      })
    : [];
  return { ...group, gradeDocuments, canManage, isManager: manager };
}

export async function accessibleGroupWhere(ctx: WorkspaceContext) {
  return isManager(ctx.membership.role) ? { centerId: ctx.center.id } : { centerId: ctx.center.id, ...groupAccessWhere(ctx.user.id) };
}

export async function getGradeDetail(ctx: WorkspaceContext, gradeId: string) {
  const manager = isManager(ctx.membership.role);
  const grade = await db.grade.findFirst({
    where: {
      id: gradeId,
      centerId: ctx.center.id,
      ...(manager ? {} : { classes: { some: groupAccessWhere(ctx.user.id) } }),
    },
    include: {
      classes: {
        where: manager ? undefined : groupAccessWhere(ctx.user.id),
        orderBy: [{ status: "asc" }, { name: "asc" }],
        include: {
          mainTeacher: { select: { id: true, name: true, email: true } },
          learners: { select: { learnerId: true } },
          enrolments: { where: { status: "ACTIVE" }, select: { learnerId: true } },
          schedulePatterns: { where: { active: true }, select: { id: true, weekdays: true, startTime: true, endTime: true } },
        },
      },
      documents: {
        where: { scope: "GRADE" },
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, description: true, fileName: true, contentType: true, size: true, createdAt: true },
      },
    },
  });
  if (!grade) throw new WorkspaceError("Grade not found.", 404);
  return { ...grade, isManager: manager };
}
