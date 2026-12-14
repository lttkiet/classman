import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { bulkCancelSessions } from "@/lib/sessions";
import { requireWorkspace } from "@/lib/workspace";

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const body = await readJson(request);
    const result = await withIdempotency(
      ctx,
      request,
      "sessions.bulk-cancel",
      hashRequest(body),
      async (tx) => {
        const data = await bulkCancelSessions(ctx, body, tx);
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
