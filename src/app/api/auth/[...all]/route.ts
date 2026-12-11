import { createHash } from "node:crypto";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizePasswordPolicy, validatePasswordAgainstPolicy } from "@/lib/password-policy";
import { toNextJsHandler } from "better-auth/next-js";

const handlers = toNextJsHandler(auth);

export const GET = handlers.GET;
export const PATCH = handlers.PATCH;
export const PUT = handlers.PUT;
export const DELETE = handlers.DELETE;

const policySelect = {
  passwordMinLength: true,
  passwordRequireUppercase: true,
  passwordRequireLowercase: true,
  passwordRequireNumber: true,
  passwordRequireSpecial: true,
} as const;

async function resolveCenterPolicy(userId?: string) {
  if (userId) {
    const membership = await db.membership.findUnique({
      where: { userId },
      select: { center: { select: policySelect } },
    });
    if (membership?.center) {
      return normalizePasswordPolicy(membership.center);
    }
  }
  const center = await db.center.findFirst({
    where: { singleton: true },
    select: policySelect,
  });
  return normalizePasswordPolicy(center);
}

export async function POST(request: Request) {
  const { pathname } = new URL(request.url);

  if (pathname.endsWith("/sign-up/email")) {
    const token = request.headers.get("x-center-invitation");
    const body = await request.clone().json().catch(() => null) as { email?: string; password?: string; confirmPassword?: string } | null;
    const tokenHash = token ? createHash("sha256").update(token).digest("hex") : "";
    const invitation = tokenHash ? await db.invitation.findFirst({
      where: { tokenHash, acceptedAt: null, expiresAt: { gt: new Date() } },
      select: { email: true, center: { select: policySelect } },
    }) : null;
    if (!invitation || invitation.email.toLowerCase() !== body?.email?.toLowerCase()) {
      return Response.json({ message: "A valid center invitation is required to create an account." }, { status: 403 });
    }
    if (typeof body?.confirmPassword === "string" && body.password !== body.confirmPassword) {
      return Response.json({ message: "The new passwords do not match." }, { status: 422 });
    }
    const policy = normalizePasswordPolicy(invitation.center);
    const policyError = validatePasswordAgainstPolicy(body?.password ?? "", policy);
    if (policyError) {
      return Response.json({ message: policyError }, { status: 422 });
    }
  } else if (pathname.endsWith("/change-password") || pathname.endsWith("/reset-password")) {
    const body = await request.clone().json().catch(() => null) as { newPassword?: string; confirmPassword?: string } | null;
    const newPassword = body?.newPassword ?? "";
    if (typeof body?.confirmPassword === "string" && newPassword !== body.confirmPassword) {
      return Response.json({ message: "The new passwords do not match." }, { status: 422 });
    }
    const session = pathname.endsWith("/change-password")
      ? await auth.api.getSession({ headers: request.headers }).catch(() => null)
      : null;
    const policy = await resolveCenterPolicy(session?.user?.id);
    const policyError = validatePasswordAgainstPolicy(newPassword, policy);
    if (policyError) {
      return Response.json({ message: policyError }, { status: 422 });
    }
  }

  return handlers.POST(request);
}
