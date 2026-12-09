import { db } from "@/lib/db";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { recordAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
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

export async function listMessages(ctx: WorkspaceContext) {
  const manager = isManager(ctx.membership.role);
  const messages = await db.message.findMany({
    where: {
      centerId: ctx.center.id,
      ...(manager ? {} : { OR: [{ authorId: ctx.user.id }, { recipients: { some: { learner: learnerAccessWhere(ctx.user.id) } } }] }),
    },
    include: messageInclude,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const learners = await db.learner.findMany({
    where: { centerId: ctx.center.id, status: "ACTIVE", ...(manager ? {} : learnerAccessWhere(ctx.user.id)) },
    include: { parentContacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] }, enrolments: { where: { status: "ACTIVE" }, include: { group: { select: { name: true } } } } },
    orderBy: { name: "asc" },
  });
  return {
    messages,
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
  const contacts = await db.parentContact.findMany({
    where: { learnerId: { in: learnerIds }, learner: learnerWhere, ...(recipientIds.length ? { id: { in: recipientIds } } : { receivesUpdates: true }) },
    include: { learner: { select: { id: true } } },
  });
  if (!contacts.length) throw new WorkspaceError("Choose at least one parent contact with an email address.", 422);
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
      await sendEmail(recipient.parentContact.email, message.subject, message.body);
      await db.messageRecipient.update({ where: { id: recipient.id }, data: { deliveryStatus: "SENT" } });
    } catch {
      failed += 1;
      await db.messageRecipient.update({ where: { id: recipient.id }, data: { deliveryStatus: "FAILED" } });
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
  const contacts = await eligibleContacts(ctx, data.learnerIds, data.recipientIds);
  const message = await db.message.create({
    data: {
      centerId: ctx.center.id,
      type: data.type,
      authorId: ctx.user.id,
      subject: data.subject,
      body: data.body,
      channel: data.channel,
      status: data.send === false ? "DRAFT" : "DRAFT",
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
