import { NextResponse } from "next/server";
import { recordPayment } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function POST(request: Request) {
  try {
    const result = await recordPayment(await requireWorkspace(), await readJson(request));
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
