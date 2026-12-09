import { NextResponse } from "next/server";
import { attendancePreview, saveAttendance } from "@/lib/attendance";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await attendancePreview(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await saveAttendance(await requireWorkspace(), id, await readJson(request)) });
  } catch (error) {
    return jsonError(error);
  }
}
