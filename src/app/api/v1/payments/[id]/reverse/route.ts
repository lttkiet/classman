import { NextResponse } from "next/server";
import { z } from "zod";
import { reversePayment } from "@/lib/fees";
import { jsonError, readJson, validationError } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };
const schema = z.object({ reason: z.string().trim().min(1).max(500) });

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError(parsed.error.issues, "Add a reason for reversing this payment.");
    const result = await withIdempotency(
      ctx,
      request,
      "payments.reverse",
      hashRequest({ paymentId: id, reason: parsed.data.reason }),
      async (tx) => {
        const data = await reversePayment(ctx, id, parsed.data.reason, tx);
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
