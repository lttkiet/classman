import { NextResponse } from "next/server";
import { createCharge } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function POST(request: Request) {
  try {
    return NextResponse.json({ data: await createCharge(await requireWorkspace(), await readJson(request)) }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
