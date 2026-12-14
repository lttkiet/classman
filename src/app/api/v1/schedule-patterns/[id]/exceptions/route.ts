import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { addScheduleException } from "@/lib/schedule";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await addScheduleException(await requireWorkspace(), id, await readJson(request)) }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
