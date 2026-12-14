import { NextResponse } from "next/server";
import { applyMoneyCredit } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const body = await readJson(request).catch(() => ({}));
    const result = await withIdempotency(
      ctx,
      request,
      "charges.apply-credit",
      hashRequest({ chargeId: id, body }),
      async (tx) => {
        const data = await applyMoneyCredit(ctx, id, body, tx);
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
