import { NextResponse } from "next/server";
import { deleteMessage, sendDraft } from "@/lib/messages";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await sendDraft(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    await deleteMessage(await requireWorkspace(), id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
