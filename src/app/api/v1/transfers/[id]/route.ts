import { NextResponse } from "next/server";
import { jsonError, readJson, validationError } from "@/lib/http";
import { respondToTransfer, respondTransferSchema } from "@/lib/transfers";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const parsed = respondTransferSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError(parsed.error.issues, "Invalid response.");
    return NextResponse.json({ data: await respondToTransfer(ctx, id, parsed.data) });
  } catch (error) {
    return jsonError(error, request);
  }
}
