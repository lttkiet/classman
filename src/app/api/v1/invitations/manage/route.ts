import { NextResponse } from "next/server";
import { assertCanManage } from "@/lib/api";
import { db } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    await assertCanManage(ctx);
    const invitations = await db.invitation.findMany({
      where: { centerId: ctx.center.id },
      orderBy: { createdAt: "desc" },
      include: { invitedBy: { select: { name: true } } },
    });
    return NextResponse.json({
      data: invitations.map((invitation) => ({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        invitedBy: invitation.invitedBy.name,
        createdAt: invitation.createdAt,
        expiresAt: invitation.expiresAt,
        lastSentAt: invitation.lastSentAt,
        status: invitation.acceptedAt
          ? "ACCEPTED"
          : invitation.revokedAt
            ? "REVOKED"
            : invitation.expiresAt < new Date()
              ? "EXPIRED"
              : "PENDING",
      })),
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
