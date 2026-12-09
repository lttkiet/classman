import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

type AuditInput = {
  centerId: string;
  actorId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
};

export async function recordAudit(input: AuditInput, tx: Prisma.TransactionClient | typeof db = db) {
  return tx.auditEvent.create({
    data: {
      centerId: input.centerId,
      actorId: input.actorId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      reason: input.reason ?? null,
      before: input.before === undefined ? undefined : (input.before as Prisma.InputJsonValue),
      after: input.after === undefined ? undefined : (input.after as Prisma.InputJsonValue),
    },
  });
}
