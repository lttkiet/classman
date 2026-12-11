import { NextResponse } from "next/server";
import { recordPayment } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const rawAllocations = formData.get("allocations");
      let allocations: unknown = undefined;
      if (typeof rawAllocations === "string" && rawAllocations.trim()) {
        try {
          allocations = JSON.parse(rawAllocations);
        } catch {
          throw new WorkspaceError("Invalid payment allocations.", 422);
        }
      }
      const payload = {
        learnerId: String(formData.get("learnerId") ?? ""),
        amount: Number(formData.get("amount")),
        method: String(formData.get("method") ?? ""),
        reference: formData.get("reference") ? String(formData.get("reference")) : null,
        note: formData.get("note") ? String(formData.get("note")) : null,
        allocations,
      };
      const file = formData.get("proof");
      let proof: { fileName: string; contentType: string; data: Uint8Array } | undefined;
      if (file instanceof File && file.size > 0) {
        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
          throw new WorkspaceError("Payment proof must be a PNG, JPEG, WebP, or GIF image.", 422);
        }
        if (file.size > MAX_PROOF_BYTES) {
          throw new WorkspaceError("Payment proof image must be 5 MB or smaller.", 422);
        }
        proof = {
          fileName: file.name || "payment-proof",
          contentType: file.type,
          data: new Uint8Array(await file.arrayBuffer()),
        };
      }
      const result = await recordPayment(ctx, payload, proof);
      return NextResponse.json({ data: result }, { status: 201 });
    }

    const result = await recordPayment(ctx, await readJson(request));
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
