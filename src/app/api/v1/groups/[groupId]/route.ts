import { NextResponse } from "next/server";
import { deleteResource, updateResource } from "@/lib/api";
import { jsonError, readJson } from "@/lib/http";
import { getClassDetail } from "@/lib/students";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ groupId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { groupId } = await params;
    return NextResponse.json({ data: await getClassDetail(await requireWorkspace(), groupId) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { groupId } = await params;
    const data = await updateResource(await requireWorkspace(), "groups", groupId, await readJson(request));
    return NextResponse.json({ data });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { groupId } = await params;
    await deleteResource(await requireWorkspace(), "groups", groupId);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
