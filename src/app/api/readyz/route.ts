import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { problemResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Readiness probe. Verifies that the app can reach Prisma/PostgreSQL before a
 * container is sent traffic. Failures return 503 without exposing driver or
 * connection details.
 */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json(
      { status: "ready", checks: { database: "ok" } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Readiness check failed", error);
    return problemResponse({
      status: 503,
      detail: "The database is not ready.",
      headers: { "Cache-Control": "no-store" },
    });
  }
}
