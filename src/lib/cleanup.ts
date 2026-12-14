import { db } from "@/lib/db";

const STALE_INVITATION_DAYS = 30;

export async function cleanupExpiredRecords(now = new Date()) {
  const staleCutoff = new Date(now.getTime() - STALE_INVITATION_DAYS * 86400000);

  const [idempotencyKeys, verifications, invitations] = await Promise.all([
    db.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.verification.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.invitation.deleteMany({
      where: {
        acceptedAt: null,
        OR: [
          { expiresAt: { lt: staleCutoff } },
          { revokedAt: { lt: staleCutoff } },
        ],
      },
    }),
  ]);

  return {
    idempotencyKeysDeleted: idempotencyKeys.count,
    verificationsDeleted: verifications.count,
    invitationsDeleted: invitations.count,
  };
}
