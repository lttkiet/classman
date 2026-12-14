import { NextResponse } from "next/server";
import { jsonError, readJson, validationError } from "@/lib/http";
import { createTransfer, createTransferSchema, listTransfers } from "@/lib/transfers";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    return NextResponse.json({ data: await listTransfers(await requireWorkspace()) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const parsed = createTransferSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError(parsed.error.issues, "Invalid transfer request.");
    return NextResponse.json({ data: await createTransfer(ctx, parsed.data) }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
