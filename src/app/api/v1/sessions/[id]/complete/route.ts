import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { markComplete } from "@/lib/sessions";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await markComplete(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error);
  }
}
