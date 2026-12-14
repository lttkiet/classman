import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Liveness probe. Deliberately unauthenticated and dependency-free so Docker,
 * a load balancer or a deploy controller can distinguish a wedged process
 * from a healthy one without touching the database.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "classman",
      uptime: Math.floor(process.uptime()),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
