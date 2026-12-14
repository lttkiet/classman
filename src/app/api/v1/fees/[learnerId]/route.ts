import { NextResponse } from "next/server";
import { getLearnerFees } from "@/lib/fees";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ learnerId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { learnerId } = await params;
    return NextResponse.json({ data: await getLearnerFees(await requireWorkspace(), learnerId) });
  } catch (error) {
    return jsonError(error, request);
  }
}
