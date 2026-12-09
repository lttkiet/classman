import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { generateLessons } from "@/lib/schedule";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await generateLessons(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error);
  }
}
