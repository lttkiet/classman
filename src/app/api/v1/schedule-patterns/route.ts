import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { createSchedulePattern, listSchedulePatterns } from "@/lib/schedule";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const groupId = new URL(request.url).searchParams.get("groupId") ?? undefined;
    return NextResponse.json({ data: await listSchedulePatterns(await requireWorkspace(), groupId) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    return NextResponse.json({ data: await createSchedulePattern(await requireWorkspace(), await readJson(request)) }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
