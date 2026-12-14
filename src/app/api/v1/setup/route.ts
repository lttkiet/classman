import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { jsonError, readJson } from "@/lib/http";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { centerSchema } from "@/lib/validation";
import { headers } from "next/headers";
import { WorkspaceError } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) throw new WorkspaceError("Sign in required.", 401);
    const membership = await db.membership.findUnique({ where: { userId: session.user.id }, include: { center: true } });
    return NextResponse.json({ hasCenter: Boolean(membership), center: membership?.center ?? null });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    enforceRateLimit(request, "setup.bootstrap", RATE_LIMITS.setup);
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) throw new WorkspaceError("Sign in required.", 401);
    const parsed = centerSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid center name.", 422);

    const center = await db.$transaction(async (tx) => {
      // Bootstrap is permanently one-time. The advisory lock closes the race
      // between two first-run requests; the singleton unique index is the
      // final backstop if anything bypasses this route.
      await advisoryXactLock(tx, "setup:bootstrap");
      const [existing, existingCenter] = await Promise.all([
        tx.membership.findUnique({ where: { userId: session.user.id } }),
        tx.center.findFirst({ select: { id: true } }),
      ]);
      if (existing) throw new WorkspaceError("This account already belongs to a center.", 409);
      if (existingCenter) throw new WorkspaceError("A center already exists. Ask its administrator for an invitation.", 409);
      const created = await tx.center.create({
        data: {
          name: parsed.data.name,
          mode: parsed.data.mode ?? "SOLO",
          timezone: parsed.data.timezone ?? "Asia/Ho_Chi_Minh",
          currency: parsed.data.currency ?? "VND",
          locale: parsed.data.locale ?? "en",
        },
      });
      await tx.membership.create({ data: { centerId: created.id, userId: session.user.id, role: "OWNER" } });
      return created;
    });
    return NextResponse.json({ center }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
