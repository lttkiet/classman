import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { assignCover, removeCover } from "@/lib/sessions";
import { coverSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const parsed = coverSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError("Choose a substitute teacher.", 422);
    return NextResponse.json({ data: await assignCover(await requireWorkspace(), id, parsed.data.teacherId) }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const teacherId = new URL(request.url).searchParams.get("teacherId");
    if (!teacherId) throw new WorkspaceError("Choose the substitute to remove.", 422);
    await removeCover(await requireWorkspace(), id, teacherId);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return jsonError(error, request);
  }
}
