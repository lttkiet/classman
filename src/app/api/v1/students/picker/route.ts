import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { studentPicker } from "@/lib/students";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    return NextResponse.json({ data: await studentPicker(await requireWorkspace()) });
  } catch (error) {
    return jsonError(error, request);
  }
}
