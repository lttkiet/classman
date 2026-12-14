import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { generateLessons } from "@/lib/schedule";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const dryRun = new URL(request.url).searchParams.get("dryRun") === "true";
    if (dryRun) {
      return NextResponse.json({ data: await generateLessons(ctx, id, { dryRun: true }) });
    }
    const result = await withIdempotency(
      ctx,
      request,
      "schedule.generate",
      hashRequest({ patternId: id }),
      async (tx) => {
        const data = await generateLessons(ctx, id, { dryRun: false }, tx);
        return { status: 200, body: { data } };
      },
    );
    return NextResponse.json(result.body, {
      status: result.status,
      headers: result.replayed ? { "Idempotency-Replayed": "true" } : undefined,
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
