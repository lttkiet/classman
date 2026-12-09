import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { assertCanManage } from "@/lib/api";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";
import { z } from "zod";

type RouteContext = { params: Promise<{ id: string }> };
const actionSchema = z.object({ action: z.enum(["resend", "revoke"]) });

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    await assertCanManage(ctx);
    const { id } = await params;
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success) return NextResponse.json({ error: "Choose resend or revoke." }, { status: 422 });
    const invitation = await db.invitation.findFirst({ where: { id, centerId: ctx.center.id } });
    if (!invitation) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
    if (invitation.acceptedAt) return NextResponse.json({ error: "This invitation has already been accepted." }, { status: 409 });
    if (parsed.data.action === "revoke") {
      const updated = await db.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      return NextResponse.json({ data: { id: updated.id, status: "REVOKED" } });
    }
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
    return jsonError(error);
  }
}
