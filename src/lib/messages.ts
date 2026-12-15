import { db } from "@/lib/db";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
import { normalizeMailgunMessageId } from "@/lib/mailgun-webhook";
import { pageInfo, parsePagination, readEnumParam, readStringParam } from "@/lib/pagination";
import { sanitizeEmailBody, sanitizeEmailHeader } from "@/lib/text-safety";
import { messageSchema } from "@/lib/validation";

const messageInclude = {
  author: { select: { id: true, name: true } },
  recipients: {
    include: {
      learner: { select: { id: true, name: true } },
      parentContact: { select: { id: true, name: true, email: true, relationship: true } },
    },
  },
} as const;

export async function listMessages(ctx: WorkspaceContext, request?: Request) {
  const manager = isManager(ctx.membership.role);
  const filters: Record<string, unknown>[] = [];
  if (!manager) filters.push({ OR: [{ authorId: ctx.user.id }, { recipients: { some: { learner: learnerAccessWhere(ctx.user.id) } } }] });
  const type = readEnumParam(request, "type", ["LEARNING", "ATTENDANCE", "HOMEWORK", "PROGRESS", "FEE", "ANNOUNCEMENT"] as const);
  if (type) filters.push({ type });
  const status = readEnumParam(request, "status", ["DRAFT", "SENT", "FAILED"] as const);
  if (status) filters.push({ status });
  const learnerId = readStringParam(request, "learnerId", 80);
  if (learnerId) filters.push({ recipients: { some: { learnerId } } });
  const q = readStringParam(request, "q", 80);
  if (q) filters.push({ subject: { contains: q, mode: "insensitive" } });
  const where = {
    centerId: ctx.center.id,
    ...(filters.length ? { AND: filters } : {}),
  };
  const pagination = parsePagination(request, { defaultPageSize: 50, maxPageSize: 200 });
  const [messages, total] = await Promise.all([
    db.message.findMany({
      where,
      include: messageInclude,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    db.message.count({ where }),
  ]);
  const learners = await db.learner.findMany({
    where: { centerId: ctx.center.id, status: "ACTIVE", ...(manager ? {} : learnerAccessWhere(ctx.user.id)) },
    include: { parentContacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] }, enrolments: { where: { status: "ACTIVE" }, include: { group: { select: { name: true } } } } },
    orderBy: { name: "asc" },
  });
  return {
    messages,
    pageInfo: pageInfo(total, pagination),
    learners: learners.map((learner) => ({
      id: learner.id,
      name: learner.name,
      classes: learner.enrolments.map((enrolment) => enrolment.group?.name).filter(Boolean),
      contacts: learner.parentContacts.map((contact) => ({ id: contact.id, name: contact.name, email: contact.email, relationship: contact.relationship, isPrimary: contact.isPrimary, receivesUpdates: contact.receivesUpdates })),
    })),
  };
}

async function eligibleContacts(ctx: WorkspaceContext, learnerIds: string[], recipientIds: string[]) {
  const learnerWhere = isManager(ctx.membership.role)
    ? { centerId: ctx.center.id }
    : { centerId: ctx.center.id, ...learnerAccessWhere(ctx.user.id) };
  const uniqueLearnerIds = [...new Set(learnerIds)];
  const learners = await db.learner.findMany({
    where: { id: { in: uniqueLearnerIds }, ...learnerWhere },
    select: { id: true },
  });
  if (learners.length !== uniqueLearnerIds.length) {
    throw new WorkspaceError("Choose students from this center.", 422);
  }
  const contacts = await db.parentContact.findMany({
    where: { centerId: ctx.center.id, learnerId: { in: uniqueLearnerIds }, learner: learnerWhere, ...(recipientIds.length ? { id: { in: recipientIds } } : { receivesUpdates: true }) },
    include: { learner: { select: { id: true } } },
  });
  if (!contacts.length) throw new WorkspaceError("Choose at least one parent contact with an email address.", 422);
  const uniqueRecipientIds = [...new Set(recipientIds)];
  if (uniqueRecipientIds.length && contacts.length !== uniqueRecipientIds.length) {
    throw new WorkspaceError("Choose parent contacts belonging to the selected students.", 422);
  }
  return contacts;
}

async function deliver(ctx: WorkspaceContext, messageId: string) {
  const message = await db.message.findFirst({
    where: { id: messageId, centerId: ctx.center.id },
    include: { recipients: { include: { parentContact: true } } },
  });
  if (!message) throw new WorkspaceError("Message not found.", 404);
  let failed = 0;
  for (const recipient of message.recipients) {
    if (message.channel === "COPY") {
      await db.messageRecipient.update({ where: { id: recipient.id }, data: { deliveryStatus: "COPIED" } });
      continue;
    }
    if (!recipient.parentContact?.email) {
      failed += 1;
      await db.messageRecipient.update({ where: { id: recipient.id }, data: { deliveryStatus: "FAILED" } });
      continue;
    }
    try {
      const delivery = await sendEmail(recipient.parentContact.email, message.subject, message.body);
      await db.messageRecipient.update({
        where: { id: recipient.id },
        data: {
          deliveryStatus: "SENT",
          providerMessageId: delivery.id ? normalizeMailgunMessageId(delivery.id) : null,
          bounceReason: null,
        },
      });
    } catch (error) {
      failed += 1;
      await db.messageRecipient.update({
        where: { id: recipient.id },
        data: {
          deliveryStatus: "FAILED",
          bounceReason: error instanceof Error ? error.message.slice(0, 500) : "Email delivery failed.",
        },
      });
    }
  }
  const status = failed === message.recipients.length ? "FAILED" : "SENT";
  const updated = await db.message.update({ where: { id: message.id }, data: { status, sentAt: new Date() }, include: messageInclude });
  await recordAudit({
    centerId: ctx.center.id,
    actorId: ctx.user.id,
    entityType: "Message",
    entityId: message.id,
    action: "message.sent",
    after: { channel: message.channel, status, recipients: message.recipients.length, failed },
  });
  return updated;
}

export async function sendMessage(ctx: WorkspaceContext, input: unknown) {
  const parsed = messageSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid message.", 422);
  const data = parsed.data;
  if (data.type === "ANNOUNCEMENT" && !isManager(ctx.membership.role)) throw new WorkspaceError("Only managers can send centre announcements.", 403);
  const subject = sanitizeEmailHeader(data.subject);
  const body = sanitizeEmailBody(data.body);
  if (!subject || !body) throw new WorkspaceError("Add a subject and message body.", 422);
  const contacts = await eligibleContacts(ctx, data.learnerIds, data.recipientIds);
  const message = await db.message.create({
    data: {
      centerId: ctx.center.id,
      type: data.type,
      authorId: ctx.user.id,
      subject,
      body,
      channel: data.channel,
      status: "DRAFT",
      recipients: {
        create: contacts.map((contact) => ({ centerId: ctx.center.id, learnerId: contact.learnerId, parentContactId: contact.id })),
      },
    },
    include: messageInclude,
  });
  if (data.send === false) return message;
  return deliver(ctx, message.id);
}

export async function sendDraft(ctx: WorkspaceContext, id: string) {
  const message = await db.message.findFirst({ where: { id, centerId: ctx.center.id } });
  if (!message) throw new WorkspaceError("Message not found.", 404);
  if (!isManager(ctx.membership.role) && message.authorId !== ctx.user.id) throw new WorkspaceError("You can only send your own messages.", 403);
  if (message.status === "SENT") throw new WorkspaceError("This message has already been sent.", 409);
  return deliver(ctx, id);
}

export async function deleteMessage(ctx: WorkspaceContext, id: string) {
  const message = await db.message.findFirst({ where: { id, centerId: ctx.center.id } });
  if (!message) throw new WorkspaceError("Message not found.", 404);
  if (!isManager(ctx.membership.role) && message.authorId !== ctx.user.id) throw new WorkspaceError("You can only delete your own messages.", 403);
  if (message.status !== "DRAFT") throw new WorkspaceError("Only drafts can be deleted. Sent messages stay in history.", 409);
  return db.message.delete({ where: { id } });
}
