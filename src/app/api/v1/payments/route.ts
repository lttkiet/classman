import { NextResponse } from "next/server";
import sanitize from "sanitize-filename";
import { listPayments, recordPayment } from "@/lib/fees";
import { jsonError, readFormData, readJson } from "@/lib/http";
import { hashRequest, hashUpload, withIdempotency } from "@/lib/idempotency";
import { ALLOWED_IMAGE_TYPES, validateUpload } from "@/lib/upload";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export async function GET(request: Request) {
  try {
    return NextResponse.json(await listPayments(await requireWorkspace(), request));
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const contentType = request.headers.get("content-type") ?? "";
    let payload: unknown;
    let proof: { fileName: string; contentType: string; data: Uint8Array } | undefined;
    let hashSource: unknown;

    if (contentType.includes("multipart/form-data")) {
      const formData = await readFormData(request, MAX_PROOF_BYTES + 256 * 1024);
      const rawAllocations = formData.get("allocations");
      let allocations: unknown = undefined;
      if (typeof rawAllocations === "string" && rawAllocations.trim()) {
        try {
          allocations = JSON.parse(rawAllocations);
        } catch {
          throw new WorkspaceError("Invalid payment allocations.", 422);
        }
      }
      payload = {
        learnerId: String(formData.get("learnerId") ?? ""),
        amount: Number(formData.get("amount")),
        method: String(formData.get("method") ?? ""),
        reference: formData.get("reference") ? String(formData.get("reference")) : null,
        note: formData.get("note") ? String(formData.get("note")) : null,
        allocations,
      };
      const file = formData.get("proof");
      if (file instanceof File && file.size > 0) {
        const validated = await validateUpload(file, {
          allowed: ALLOWED_IMAGE_TYPES,
          maxBytes: MAX_PROOF_BYTES,
          label: "payment proof",
        });
        proof = {
          fileName: (sanitize(validated.fileName) || "payment-proof").slice(0, 240),
          contentType: validated.contentType,
          data: validated.data,
        };
      }
      hashSource = { payload, proof: proof ? hashUpload(proof) : null };
    } else if (contentType.includes("application/json") || !contentType) {
      payload = await readJson(request);
      hashSource = payload;
    } else {
      throw new WorkspaceError("Use JSON or multipart form data.", 415);
    }

    const result = await withIdempotency(
      ctx,
      request,
      "payments.create",
      hashRequest(hashSource),
      async (tx) => {
        const data = await recordPayment(ctx, payload, proof, tx);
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
