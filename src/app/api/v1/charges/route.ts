import { NextResponse } from "next/server";
import { createCharge, listCharges } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    return NextResponse.json(await listCharges(await requireWorkspace(), request));
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const body = await readJson(request);
    const result = await withIdempotency(
      ctx,
      request,
      "charges.create",
      hashRequest(body),
      async (tx) => {
        const data = await createCharge(ctx, body, tx);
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
