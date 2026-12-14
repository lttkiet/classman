import { NextResponse } from "next/server";
import { attendancePreview, saveAttendance } from "@/lib/attendance";
import { jsonError, readJson } from "@/lib/http";
import { hashRequest, withIdempotency } from "@/lib/idempotency";
import { requireWorkspace } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    return NextResponse.json({ data: await attendancePreview(await requireWorkspace(), id) });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PUT(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const body = await readJson(request);
    const result = await withIdempotency(
      ctx,
      request,
      "sessions.attendance.save",
      hashRequest({ sessionId: id, body }),
      async (tx) => {
        const data = await saveAttendance(ctx, id, body, tx);
        return { status: 200, body: { data } };
      },
    );
    return NextResponse.json(result.body, {
      status: result.status,
      headers: result.replayed ? { "Idempotency-Replayed": "true" } : undefined,
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
