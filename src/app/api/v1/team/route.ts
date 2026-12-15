import { createHash, randomBytes } from "node:crypto";
import { CenterRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { assertCanManage, centerStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { jsonError, readJson } from "@/lib/http";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { invitationSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const staff = await centerStaff(await requireWorkspace());
    return NextResponse.json({ data: staff });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    await assertCanManage(ctx);
    enforceRateLimit(request, "team.invite", RATE_LIMITS.invitationSend, ctx.user.id);
    const parsed = invitationSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid invitation.", 422);
    }
    const email = parsed.data.email.toLowerCase();
    const existingMembership = await db.membership.findFirst({
      where: { user: { email } },
      select: { id: true },
    });
    if (existingMembership) {
      throw new WorkspaceError("This person is already part of the center.", 409);
    }
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const invitation = await db.invitation.create({
      data: {
        centerId: ctx.center.id,
        email,
        role: parsed.data.role as CenterRole,
        tokenHash,
        expiresAt: new Date(Date.now() + 7 * 86400000),
        invitedById: ctx.user.id,
      },
    });
    const url = `${process.env.APP_URL ?? "http://localhost:3000"}/invite/${token}`;
    let emailSent = true;
    try {
      await sendEmail(
        email,
        `Join ${ctx.center.name} on Classman`,
        `${ctx.user.name} invited you to ${ctx.center.name}. Accept your invitation: ${url}`,
      );
    } catch {
      emailSent = false;
    }
    return NextResponse.json(
      {
        data: {
          id: invitation.id,
          email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
          inviteUrl: url,
          emailSent,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error, request);
  }
}
