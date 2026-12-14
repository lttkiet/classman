import { NextResponse } from "next/server";
import { deleteResource, updateResource } from "@/lib/api";
import { jsonError, readJson } from "@/lib/http";
import { getStudentDetail } from "@/lib/students";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await getStudentDetail(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const data = await updateResource(await requireWorkspace(), "learners", id, await readJson(request));
    return NextResponse.json({ data });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    await deleteResource(await requireWorkspace(), "learners", id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
