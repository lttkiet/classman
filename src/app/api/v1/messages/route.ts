import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { listMessages, sendMessage } from "@/lib/messages";
import { requireWorkspace } from "@/lib/workspace";

export async function GET() {
  try {
    return NextResponse.json({ data: await listMessages(await requireWorkspace()) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const result = await sendMessage(await requireWorkspace(), await readJson(request));
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
