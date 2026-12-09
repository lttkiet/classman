import { NextResponse } from "next/server";
import { listFeeStudents } from "@/lib/fees";
import { jsonError } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";

export async function GET() {
  try {
    return NextResponse.json({ data: await listFeeStudents(await requireWorkspace()) });
  } catch (error) {
    return jsonError(error);
  }
}
