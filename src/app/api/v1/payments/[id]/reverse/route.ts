import { NextResponse } from "next/server";
import { reversePayment } from "@/lib/fees";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace } from "@/lib/workspace";
import { z } from "zod";

type RouteContext = { params: Promise<{ id: string }> };
const schema = z.object({ reason: z.string().trim().min(1).max(500) });

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { id } = await params;
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return NextResponse.json({ error: "Add a reason for reversing this payment." }, { status: 422 });
    return NextResponse.json({ data: await reversePayment(await requireWorkspace(), id, parsed.data.reason) });
  } catch (error) {
    return jsonError(error);
  }
}
