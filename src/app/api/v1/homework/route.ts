import { NextResponse } from "next/server";
import { createResource, listResource } from "@/lib/api";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

// The homework collection is the user-facing name for teaching assignments.
export async function GET(request: Request) {
  try {
    return NextResponse.json(await listResource(await requireWorkspace(), "assignments", request));
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function POST(request: Request) {
  try {
    const record = await createResource(await requireWorkspace(), "assignments", await readJson(request));
    return NextResponse.json({ data: record }, { status: 201 });
  } catch (error) {
    return jsonError(error, request);
  }
}
