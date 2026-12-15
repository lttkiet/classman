import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { assertCanManage } from "@/lib/api";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { jsonError, readJson } from "@/lib/http";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";
import { z } from "zod";

type RouteContext = { params: Promise<{ id: string }> };
const actionSchema = z.object({ action: z.enum(["resend", "revoke"]) });

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    await assertCanManage(ctx);
    const { id } = await params;
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError("Choose resend or revoke.", 422);
    const invitation = await db.invitation.findFirst({ where: { id, centerId: ctx.center.id } });
    if (!invitation) throw new WorkspaceError("Invitation not found.", 404);
    if (invitation.acceptedAt) throw new WorkspaceError("This invitation has already been accepted.", 409);
    if (parsed.data.action === "revoke") {
      const updated = await db.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      return NextResponse.json({ data: { id: updated.id, status: "REVOKED" } });
    }
    enforceRateLimit(request, "team.invite.resend", RATE_LIMITS.invitationSend, ctx.user.id);
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const updated = await db.invitation.update({
      where: { id },
      data: { tokenHash, revokedAt: null, expiresAt: new Date(Date.now() + 7 * 86400000), lastSentAt: new Date() },
    });
    const inviteUrl = `${process.env.APP_URL ?? "http://localhost:3000"}/invite/${token}`;
    let emailSent = true;
    try {
      await sendEmail(
        updated.email,
        `Join ${ctx.center.name} on Classman`,
        `${ctx.user.name} invited you to ${ctx.center.name}. Accept your invitation: ${inviteUrl}`,
      );
    } catch {
      emailSent = false;
    }
    return NextResponse.json({ data: { id: updated.id, status: "PENDING", inviteUrl, emailSent } });
  } catch (error) {
    return jsonError(error, request);
  }
}
