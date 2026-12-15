import { z } from "zod";

const optionalText = z.string().trim().max(2000).optional().nullable();
const httpUrl = z.url().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}, "Use an http or https link.");

export const attendanceValues = [
  "NOT_MARKED",
  "PRESENT",
  "LATE",
  "ABSENT",
  "EXCUSED",
  "ABSENT_WITH_NOTICE",
  "ABSENT_WITHOUT_NOTICE",
  "CENTRE_CANCELLED",
] as const;

export const resourceSchemas = {
  grades: z.object({
    name: z.string().trim().min(1).max(80),
    description: optionalText,
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  }),
  learners: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.email().or(z.literal("")).nullish(),
    phone: z.string().trim().max(40).nullish(),
    level: z.string().trim().max(80).nullish(),
    goal: optionalText,
    notes: optionalText,
    assignedTeacherId: z.string().optional().nullable(),
    groupId: z.string().min(1).optional(),
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  }),
  groups: z.object({
    name: z.string().trim().min(2).max(120),
    subject: z.string().trim().min(1).max(100),
    gradeId: z.string().optional().nullable(),
    mainTeacherId: z.string().optional().nullable(),
    level: z.string().trim().max(80).nullish(),
    description: optionalText,
    startDate: z.union([z.iso.datetime(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).or(z.literal("")).optional().nullable(),
    endDate: z.union([z.iso.datetime(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).or(z.literal("")).optional().nullable(),
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  }),
  sessions: z.object({
    title: z.string().trim().min(2).max(160),
    learnerId: z.string().min(1).optional().nullable(),
    groupId: z.string().min(1).optional().nullable(),
    learnerIds: z.array(z.string().min(1)).max(100).optional(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    status: z.enum(["SCHEDULED", "COMPLETED", "CANCELLED"]).optional(),
    attendance: z.enum(attendanceValues).optional(),
    location: z.string().trim().max(160).nullish(),
    teacherId: z.string().min(1).optional().nullable(),
    makeUpForId: z.string().min(1).optional().nullable(),
  }),
  lessons: z.object({
    title: z.string().trim().min(2).max(160),
    gradeId: z.string().optional().nullable(),
    groupId: z.string().optional().nullable(),
    subject: z.string().trim().max(100).nullish(),
    level: z.string().trim().max(80).nullish(),
    content: optionalText,
    materials: optionalText,
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  }),
  notes: z.object({
    learnerId: z.string().min(1),
    sessionId: z.string().optional().nullable(),
    title: z.string().trim().min(2).max(160),
    content: z.string().trim().min(2).max(10000),
    visibility: z.enum(["PRIVATE", "SHARED"]).optional(),
  }),
  assignments: z.object({
    learnerId: z.string().min(1).optional().nullable(),
    groupId: z.string().min(1).optional().nullable(),
    learnerIds: z.array(z.string().min(1)).max(100).optional(),
    title: z.string().trim().min(2).max(160),
    description: optionalText,
    dueAt: z.iso.datetime().optional().nullable(),
    status: z.enum(["ASSIGNED", "COMPLETED", "NEEDS_REVIEW"]).optional(),
    completedAt: z.iso.datetime().optional().nullable(),
  }),
  progress: z.object({
    learnerId: z.string().min(1),
    sessionId: z.string().optional().nullable(),
    subject: z.string().trim().min(2).max(100),
    metric: z.string().trim().max(120).nullish(),
    score: z.number().min(0).max(100).optional().nullable(),
    note: optionalText,
    visibility: z.enum(["PRIVATE", "SHARED"]).optional(),
    recordedAt: z.iso.datetime().optional(),
  }),
} as const;

export type ResourceName = keyof typeof resourceSchemas;

const timezoneSchema = z.string().trim().min(1).max(80).refine((timezone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}, "Use a valid IANA timezone name.");

export const centerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  mode: z.enum(["SOLO", "TEAM", "MANAGED"]).optional(),
  timezone: timezoneSchema.optional(),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "Enter a 3-letter currency code.").optional(),
  locale: z.enum(["en", "vi"]).optional(),
  passwordMinLength: z.number().int().min(6).max(128).optional(),
  passwordRequireUppercase: z.boolean().optional(),
  passwordRequireLowercase: z.boolean().optional(),
  passwordRequireNumber: z.boolean().optional(),
  passwordRequireSpecial: z.boolean().optional(),
});

export const invitationSchema = z.object({
  email: z.email(),
  role: z.enum(["MANAGER", "TEACHER"]).default("TEACHER"),
});

export const libraryDocumentSchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).optional(),
  scope: z.enum(["COMMON", "GRADE", "CLASS"]),
  gradeId: z.string().optional(),
  groupId: z.string().optional(),
}).refine((input) => {
  if (input.scope === "COMMON") {
    return !input.gradeId && !input.groupId;
  }
  if (input.scope === "GRADE") {
    return Boolean(input.gradeId) && !input.groupId;
  }
  return Boolean(input.groupId) && !input.gradeId;
}, {
  message: "Choose a matching grade or class for this document.",
});

export const enrolmentSchema = z.object({
  learnerId: z.string().min(1),
  groupId: z.string().optional().nullable(),
  teacherId: z.string().optional().nullable(),
  subject: z.string().trim().max(100).optional().nullable(),
  level: z.string().trim().max(80).optional().nullable(),
  startDate: z.iso.datetime().optional(),
  endDate: z.iso.datetime().optional().nullable(),
  tuitionType: z.enum(["FIXED_PERIOD", "PACKAGE"]).optional(),
  amount: z.number().int().min(0).optional(),
  periodType: z.enum(["MONTH", "TERM"]).optional(),
  credits: z.number().int().min(0).optional(),
  expiresAt: z.iso.datetime().optional().nullable(),
  firstChargeMode: z.enum(["FULL", "PRORATED", "CUSTOM"]).optional(),
  firstChargeAmount: z.number().int().min(1).optional(),
  firstChargeNote: z.string().trim().max(500).optional().nullable(),
}).refine((input) => Boolean(input.groupId) || Boolean(input.teacherId), {
  message: "Choose a class or a teacher for this enrolment.",
}).refine((input) => !input.tuitionType || Boolean(input.amount), {
  message: "Enter the tuition amount.",
}).refine((input) => !input.endDate || !input.startDate || new Date(input.endDate) >= new Date(input.startDate), {
  message: "End date must be on or after the start date.",
  path: ["endDate"],
});

export const tuitionSetupSchema = z.object({
  type: z.enum(["FIXED_PERIOD", "PACKAGE"]).optional().nullable(),
  amount: z.number().int().min(1).optional(),
  periodType: z.enum(["MONTH", "TERM"]).optional().nullable(),
  credits: z.number().int().min(0).optional().nullable(),
  expiresAt: z.iso.datetime().optional().nullable(),
  firstChargeMode: z.enum(["FULL", "PRORATED", "CUSTOM"]).optional(),
  firstChargeAmount: z.number().int().min(1).optional(),
  firstChargeNote: z.string().trim().max(500).optional().nullable(),
});

const scheduleTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time such as 09:30.");

export const schedulePatternFields = z.object({
  groupId: z.string().min(1),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
  startTime: scheduleTimeSchema,
  endTime: scheduleTimeSchema,
  effectiveFrom: z.iso.datetime(),
  effectiveTo: z.iso.datetime().optional().nullable(),
  timezone: timezoneSchema.optional(),
});

export const schedulePatternSchema = schedulePatternFields
  .refine((input) => input.endTime > input.startTime, {
    message: "End time must be after the start time.",
    path: ["endTime"],
  })
  .refine((input) => !input.effectiveTo || new Date(input.effectiveTo) > new Date(input.effectiveFrom), {
    message: "Schedule end date must be after the start date.",
    path: ["effectiveTo"],
  });

export const parentContactSchema = z.object({
  learnerId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  relationship: z.string().trim().max(60).optional(),
  email: z.email().or(z.literal("")).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  isPrimary: z.boolean().optional(),
  receivesUpdates: z.boolean().optional(),
});

export const messageSchema = z.object({
  type: z.enum(["LEARNING", "ATTENDANCE", "HOMEWORK", "PROGRESS", "FEE", "ANNOUNCEMENT"]),
  subject: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(10000),
  channel: z.enum(["EMAIL", "COPY"]).default("EMAIL"),
  recipientIds: z.array(z.string().min(1)).min(1),
  learnerIds: z.array(z.string().min(1)).min(1),
  send: z.boolean().optional(),
});

export const materialSchema = z.object({
  title: z.string().trim().min(1).max(160),
  url: httpUrl.optional().nullable(),
  sessionId: z.string().optional().nullable(),
  groupId: z.string().optional().nullable(),
  documentId: z.string().optional().nullable(),
}).refine((input) => Boolean(input.sessionId || input.groupId || input.documentId), {
  message: "Choose a class, session, or library document for this material.",
});

export const chargeSchema = z.object({
  learnerId: z.string().min(1),
  enrolmentId: z.string().optional().nullable(),
  description: z.string().trim().min(1).max(160),
  amount: z.number().int().min(1),
  dueAt: z.iso.datetime().optional().nullable(),
  source: z.string().trim().max(40).optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
});

export const paymentSchema = z.object({
  learnerId: z.string().min(1),
  amount: z.number().int().min(1),
  method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
  reference: z.string().trim().max(120).optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
  allocations: z.array(z.object({ chargeId: z.string().min(1), amount: z.number().int().min(1) })).max(50).optional(),
});

export const participantAttendanceSchema = z.object({
  learnerId: z.string().min(1),
  attendance: z.enum(attendanceValues),
  noticeGiven: z.boolean().optional(),
  overrideReason: z.string().trim().max(500).optional().nullable(),
});

export const coverSchema = z.object({
  teacherId: z.string().min(1),
});
