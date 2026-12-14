import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cleanupExpiredRecords } from "@/lib/cleanup";
import { jsonError } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

function hasValidCronSecret(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || token.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(secret));
}

export async function POST(request: Request) {
  try {
    if (!hasValidCronSecret(request)) {
      const ctx = await requireWorkspace(["OWNER"]);
      if (!ctx) throw new WorkspaceError("Forbidden.", 403);
    }
    const result = await cleanupExpiredRecords();
    return NextResponse.json({ data: result });
  } catch (error) {
    return jsonError(error, request);
  }
}
