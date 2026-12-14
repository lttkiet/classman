import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { jsonError } from "@/lib/http";
import { normalizePasswordPolicy } from "@/lib/password-policy";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ token: string }> };
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function readToken(token: string) {
  // Invitation tokens are 64 hex characters. Hash anything else too so a
  // malformed token simply misses the database instead of becoming an oracle.
  if (!token || token.length > 200) {
    throw new WorkspaceError("This invitation is invalid or has expired.", 404);
  }
  return hashToken(token);
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { token } = await params;
    enforceRateLimit(request, "invitation.read", RATE_LIMITS.invitationToken, token);
    const tokenHash = readToken(token);
    const invitation = await db.invitation.findFirst({
      where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      include: {
        center: {
          select: {
            name: true,
            passwordMinLength: true,
            passwordRequireUppercase: true,
            passwordRequireLowercase: true,
            passwordRequireNumber: true,
            passwordRequireSpecial: true,
          },
        },
      },
    });
    if (!invitation) throw new WorkspaceError("This invitation is invalid or has expired.", 404);
    return NextResponse.json({
      data: {
        email: invitation.email,
        role: invitation.role,
        centerName: invitation.center.name,
        passwordPolicy: normalizePasswordPolicy(invitation.center),
      },
    });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { token } = await params;
    enforceRateLimit(request, "invitation.redeem", RATE_LIMITS.invitationRedeem, token);
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) throw new WorkspaceError("Sign in before accepting this invitation.", 401);
    const tokenHash = readToken(token);
    const invitation = await db.invitation.findFirst({
      where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!invitation) throw new WorkspaceError("This invitation is invalid or has expired.", 404);
    if (session.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new WorkspaceError("Sign in with the email address this invitation was sent to.", 403);
    }
    const existingMembership = await db.membership.findUnique({ where: { userId: session.user.id } });
    if (existingMembership) throw new WorkspaceError("This account already belongs to a center.", 409);

    await db.$transaction(async (tx) => {
      await advisoryXactLock(tx, `invitation:${tokenHash}`);
      const fresh = await tx.invitation.findFirst({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!fresh) throw new WorkspaceError("This invitation is invalid or has expired.", 404);
      const accepted = await tx.invitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { acceptedAt: new Date() },
      });
      if (!accepted.count) throw new WorkspaceError("This invitation is invalid or has expired.", 404);
      await tx.membership.create({ data: { centerId: invitation.centerId, userId: session.user.id, role: invitation.role } });
      await tx.invitation.deleteMany({
        where: { centerId: invitation.centerId, email: { equals: invitation.email, mode: "insensitive" }, acceptedAt: null },
      });
    });
    return NextResponse.json({ data: { accepted: true, centerId: invitation.centerId } });
  } catch (error) {
    return jsonError(error, request);
  }
}
