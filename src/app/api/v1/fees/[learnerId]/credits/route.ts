import { NextResponse } from "next/server";
import { adjustLearnerCredits } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ learnerId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { learnerId } = await params;
    const body = await readJson(request);
    const result = await withIdempotency(
      ctx,
      request,
      "fees.credits.adjust",
      hashRequest({ learnerId, body }),
      async (tx) => {
        const data = await adjustLearnerCredits(ctx, learnerId, body, tx);
        return { status: 201, body: { data } };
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
