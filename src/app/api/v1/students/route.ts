import { NextResponse } from "next/server";
import { createResource, listResource } from "@/lib/api";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function GET() {
  try {
    return NextResponse.json({ data: await listResource(await requireWorkspace(), "learners") });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const record = await createResource(await requireWorkspace(), "learners", await readJson(request));
    return NextResponse.json({ data: record }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
