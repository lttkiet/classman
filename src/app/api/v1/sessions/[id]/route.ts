import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { deleteSession, getSessionDetail, updateSession } from "@/lib/sessions";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await getSessionDetail(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await updateSession(await requireWorkspace(), id, await readJson(request)) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    await deleteSession(await requireWorkspace(), id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
