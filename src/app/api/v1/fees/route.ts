import { NextResponse } from "next/server";
import { listFeeStudents } from "@/lib/fees";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    return NextResponse.json(await listFeeStudents(await requireWorkspace(), request));
  } catch (error) {
    return jsonError(error, request);
  }
}
