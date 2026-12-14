import { createHash } from "node:crypto";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { jsonError, problemResponse } from "@/lib/http";
import { normalizePasswordPolicy, validatePasswordAgainstPolicy } from "@/lib/password-policy";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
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

type AuthBody = {
  email?: string;
  password?: string;
  confirmPassword?: string;
  newPassword?: string;
  token?: string;
};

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

function limitOrRespond(
  request: Request,
  scope: string,
  policy: { limit: number; windowMs: number },
  discriminator = "",
) {
  try {
    enforceRateLimit(request, scope, policy, discriminator);
    return null;
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  const { pathname } = new URL(request.url);
  const body = await request.clone().json().catch(() => null) as AuthBody | null;

  if (pathname.endsWith("/sign-in/email")) {
    const limited = limitOrRespond(request, "auth.sign-in", RATE_LIMITS.signIn, body?.email ?? "");
    if (limited) return limited;
  } else if (pathname.endsWith("/sign-up/email")) {
    const token = request.headers.get("x-center-invitation") ?? "";
    const limited = limitOrRespond(
      request,
      "auth.sign-up",
      RATE_LIMITS.signUp,
      token || body?.email || "",
    );
    if (limited) return limited;

    const tokenHash = token ? createHash("sha256").update(token).digest("hex") : "";
    const invitation = tokenHash ? await db.invitation.findFirst({
      where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { email: true, center: { select: policySelect } },
    }) : null;
    if (!invitation || invitation.email.toLowerCase() !== body?.email?.toLowerCase()) {
      return problemResponse({
        status: 403,
        detail: "A valid center invitation is required to create an account.",
      });
    }
    if (typeof body?.confirmPassword === "string" && body.password !== body.confirmPassword) {
      return problemResponse({ status: 422, detail: "The new passwords do not match." });
    }
    const policy = normalizePasswordPolicy(invitation.center);
    const policyError = validatePasswordAgainstPolicy(body?.password ?? "", policy);
    if (policyError) {
      return problemResponse({ status: 422, detail: policyError });
    }
  } else if (pathname.endsWith("/forget-password") || pathname.endsWith("/request-password-reset")) {
    const limited = limitOrRespond(
      request,
      "auth.reset-request",
      RATE_LIMITS.passwordResetRequest,
      body?.email ?? "",
    );
    if (limited) return limited;
  } else if (pathname.endsWith("/change-password") || pathname.endsWith("/reset-password")) {
    const limited = limitOrRespond(
      request,
      "auth.password-change",
      RATE_LIMITS.passwordReset,
      pathname.endsWith("/reset-password") ? body?.token ?? "" : "",
    );
    if (limited) return limited;

    const newPassword = body?.newPassword ?? "";
    if (typeof body?.confirmPassword === "string" && newPassword !== body.confirmPassword) {
      return problemResponse({ status: 422, detail: "The new passwords do not match." });
    }
    const session = pathname.endsWith("/change-password")
      ? await auth.api.getSession({ headers: request.headers }).catch(() => null)
      : null;
    const policy = await resolveCenterPolicy(session?.user?.id);
    const policyError = validatePasswordAgainstPolicy(newPassword, policy);
    if (policyError) {
      return problemResponse({ status: 422, detail: policyError });
    }
  }

  return handlers.POST(request);
}
