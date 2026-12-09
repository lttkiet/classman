import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { getStudentDetail } from "@/lib/students";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await getStudentDetail(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error);
  }
}
