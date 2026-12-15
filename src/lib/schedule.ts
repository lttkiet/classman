import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { cancelScheduledSessions } from "@/lib/sessions";
import { schedulePatternFields, schedulePatternSchema } from "@/lib/validation";

export const scheduleExceptionSchema = z.object({
  date: z.iso.datetime(),
  reason: z.string().trim().max(300).optional().nullable(),
});

const HORIZON_DAYS = 56;

export function parseWeekdays(value: string) {
  return value.split(",").map((item) => Number(item.trim())).filter((item) => Number.isInteger(item) && item >= 1 && item <= 7);
}

function dateKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function zonedToUtc(day: string, time: string, timeZone: string) {
  const guess = new Date(`${day}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(guess);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  const asUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return new Date(guess.getTime() + (guess.getTime() - asUtc));
}

function weekdayOf(date: Date, timeZone: string) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name.slice(0, 3)) === 0
    ? 7
    : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name.slice(0, 3));
}

export async function generateLessons(
  ctx: WorkspaceContext,
  patternId: string,
  options: { dryRun?: boolean } = {},
  existingTx?: Prisma.TransactionClient,
) {
  const dryRun = options.dryRun === true;
  const run = async (tx: Prisma.TransactionClient) => {
    // Serialise generation for this pattern so two concurrent POSTs cannot
    // insert the same (patternId, startsAt) rows or double-count conflicts.
    if (!dryRun) await advisoryXactLock(tx, `schedule:${ctx.center.id}:${patternId}`);
    const pattern = await tx.schedulePattern.findFirst({
      where: { id: patternId, centerId: ctx.center.id },
      include: {
        group: { select: { id: true, name: true, subject: true, mainTeacherId: true, status: true } },
        exceptions: true,
      },
    });
    if (!pattern) throw new WorkspaceError("Schedule pattern not found.", 404);
    if (!pattern.active || pattern.group.status !== "ACTIVE") throw new WorkspaceError("This class cannot receive new lessons.", 409);
    const teacherId = pattern.group.mainTeacherId;
    if (!teacherId) throw new WorkspaceError("Assign a main teacher before generating lessons.", 422);

    const weekdays = parseWeekdays(pattern.weekdays);
    const timezone = pattern.timezone || ctx.center.timezone;
    const now = new Date();
    const from = pattern.effectiveFrom > now ? pattern.effectiveFrom : now;
    const until = pattern.effectiveTo && pattern.effectiveTo < new Date(from.getTime() + HORIZON_DAYS * 86400000)
      ? pattern.effectiveTo
      : new Date(from.getTime() + HORIZON_DAYS * 86400000);
    const skipDates = new Set(pattern.exceptions.map((exception) => dateKey(exception.date, timezone)));
    const enrolments = await tx.enrolment.findMany({ where: { groupId: pattern.group.id, status: "ACTIVE" }, select: { learnerId: true } });
    const existing = await tx.teachingSession.findMany({
      where: {
        centerId: ctx.center.id,
        patternId: pattern.id,
        startsAt: { gte: new Date(from.getTime() - 86400000), lte: new Date(until.getTime() + 86400000) },
      },
      select: { startsAt: true },
    });
    const existingStarts = new Set(existing.map((session) => session.startsAt.getTime()));
    const seenDates = new Set<string>();

    let created = 0;
    let conflicts = 0;
    const preview: Array<{ startsAt: Date; endsAt: Date; conflict: boolean }> = [];
    const startDay = new Date(`${dateKey(from, timezone)}T00:00:00Z`);
    for (let offset = 0; offset <= HORIZON_DAYS; offset += 1) {
      const day = new Date(startDay.getTime() + offset * 86400000);
      const dayString = day.toISOString().slice(0, 10);
      if (day > until) break;
      if (seenDates.has(dayString)) continue;
      seenDates.add(dayString);
      if (skipDates.has(dayString)) continue;
      if (!weekdays.includes(weekdayOf(day, timezone))) continue;
      const startsAt = zonedToUtc(dayString, pattern.startTime, timezone);
      const endsAt = zonedToUtc(dayString, pattern.endTime, timezone);
      if (endsAt <= startsAt) throw new WorkspaceError("Schedule end time must be after the start time.", 422);
      if (existingStarts.has(startsAt.getTime())) continue;
      const overlap = await tx.teachingSession.count({
        where: { centerId: ctx.center.id, teacherId, status: { not: "CANCELLED" }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      });
      if (overlap > 0) {
        conflicts += 1;
        if (dryRun) preview.push({ startsAt, endsAt, conflict: true });
        continue;
      }
      if (dryRun) {
        preview.push({ startsAt, endsAt, conflict: false });
        existingStarts.add(startsAt.getTime());
        created += 1;
        continue;
      }
      await tx.teachingSession.create({
        data: {
          centerId: ctx.center.id,
          teacherId,
          groupId: pattern.group.id,
          patternId: pattern.id,
          title: pattern.group.name,
          startsAt,
          endsAt,
          participants: { create: enrolments.map((enrolment) => ({ centerId: ctx.center.id, learnerId: enrolment.learnerId })) },
        },
      });
      existingStarts.add(startsAt.getTime());
      created += 1;
    }
    if (dryRun) {
      return { dryRun: true, wouldCreate: created, conflicts, through: until, sessions: preview };
    }
    await tx.schedulePattern.update({ where: { id: pattern.id }, data: { generatedThrough: until } });
    await recordAudit({
      centerId: ctx.center.id, actorId: ctx.user.id, entityType: "SchedulePattern", entityId: pattern.id,
      action: "schedule.generated", after: { created, conflicts, through: until },
    }, tx);
    return { created, conflicts, through: until };
  };
  return existingTx ? run(existingTx) : db.$transaction(run);
}

export async function createSchedulePattern(ctx: WorkspaceContext, input: unknown) {
  const parsed = schedulePatternSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid schedule.", 422);
  const group = await db.teachingGroup.findFirst({ where: { id: parsed.data.groupId, centerId: ctx.center.id, status: "ACTIVE" } });
  if (!group) throw new WorkspaceError("Class not found.", 404);
  if (!isManager(ctx.membership.role) && group.mainTeacherId !== ctx.user.id) throw new WorkspaceError("Only the class main teacher or a manager can change the schedule.", 403);
  if (!group.mainTeacherId) throw new WorkspaceError("Assign a main teacher before generating lessons.", 422);
  if (parsed.data.endTime <= parsed.data.startTime) throw new WorkspaceError("End time must be after the start time.", 422);
  if (parsed.data.effectiveTo && new Date(parsed.data.effectiveTo) <= new Date(parsed.data.effectiveFrom)) {
    throw new WorkspaceError("Schedule end date must be after the start date.", 422);
  }
  const pattern = await db.schedulePattern.create({
    data: {
      centerId: ctx.center.id,
      groupId: group.id,
      weekdays: parsed.data.weekdays.join(","),
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      effectiveFrom: new Date(parsed.data.effectiveFrom),
      effectiveTo: parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null,
      timezone: parsed.data.timezone ?? ctx.center.timezone,
    },
  });
  await generateLessons(ctx, pattern.id);
  return pattern;
}

export async function listSchedulePatterns(ctx: WorkspaceContext, groupId?: string) {
  const manager = isManager(ctx.membership.role);
  return db.schedulePattern.findMany({
    where: { centerId: ctx.center.id, ...(groupId ? { groupId } : {}), ...(manager ? {} : { group: { mainTeacherId: ctx.user.id } }) },
    include: { group: { select: { id: true, name: true, subject: true } }, exceptions: true },
    orderBy: { createdAt: "desc" },
  });
}

function validTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export async function updateSchedulePattern(ctx: WorkspaceContext, id: string, input: unknown) {
  const pattern = await db.schedulePattern.findFirst({ where: { id, centerId: ctx.center.id }, include: { group: true } });
  if (!pattern) throw new WorkspaceError("Schedule not found.", 404);
  if (!isManager(ctx.membership.role) && pattern.group.mainTeacherId !== ctx.user.id) throw new WorkspaceError("Only the class main teacher or a manager can change the schedule.", 403);
  const parsed = schedulePatternFields.partial().safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid schedule.", 422);
  const startTime = parsed.data.startTime ?? pattern.startTime;
  const endTime = parsed.data.endTime ?? pattern.endTime;
  const effectiveFrom = parsed.data.effectiveFrom ? new Date(parsed.data.effectiveFrom) : pattern.effectiveFrom;
  const effectiveTo = parsed.data.effectiveTo === undefined
    ? pattern.effectiveTo
    : parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null;
  if (!validTime(startTime) || !validTime(endTime)) throw new WorkspaceError("Use a 24-hour time such as 09:30.", 422);
  if (endTime <= startTime) throw new WorkspaceError("End time must be after the start time.", 422);
  if (effectiveTo && effectiveTo <= effectiveFrom) throw new WorkspaceError("Schedule end date must be after the start date.", 422);
  const data: Prisma.SchedulePatternUpdateInput = {
    startTime,
    endTime,
    effectiveFrom,
    effectiveTo,
  };
  if (parsed.data.weekdays) data.weekdays = parsed.data.weekdays.join(",");
  if (parsed.data.timezone) data.timezone = parsed.data.timezone;
  return db.schedulePattern.update({ where: { id }, data });
}

export async function addScheduleException(ctx: WorkspaceContext, patternId: string, input: unknown) {
  const parsed = scheduleExceptionSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError("Enter the date to skip.", 422);
  const pattern = await db.schedulePattern.findFirst({ where: { id: patternId, centerId: ctx.center.id }, include: { group: true } });
  if (!pattern) throw new WorkspaceError("Schedule not found.", 404);
  if (!isManager(ctx.membership.role) && pattern.group.mainTeacherId !== ctx.user.id) throw new WorkspaceError("Only the class main teacher or a manager can skip lessons.", 403);
  const date = new Date(parsed.data.date);
  const targetDay = dateKey(date, pattern.timezone);
  return db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `schedule:${ctx.center.id}:${patternId}`);
    const exception = await tx.scheduleException.upsert({
      where: { patternId_date: { patternId, date } },
      create: { patternId, date, reason: parsed.data.reason || null },
      update: { reason: parsed.data.reason || null },
    });
    const candidateSessions = await tx.teachingSession.findMany({
      where: {
        centerId: ctx.center.id,
        patternId,
        status: "SCHEDULED",
      },
      include: { participants: { select: { feeDelta: true, creditEntryId: true } } },
    });
    const sessions = candidateSessions.filter((session) => dateKey(session.startsAt, pattern.timezone) === targetDay);
    const cancelledSessionIds = await cancelScheduledSessions(
      tx,
      ctx,
      sessions,
      parsed.data.reason || "Skipped date",
    );
    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "SchedulePattern",
      entityId: patternId,
      action: "schedule.exception_added",
      reason: parsed.data.reason || null,
      after: { date, cancelledSessionIds },
    }, tx);
    return exception;
  });
}