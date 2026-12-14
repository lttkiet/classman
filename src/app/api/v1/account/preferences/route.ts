import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

const prefsSchema = z.object({
  sessions: z.boolean(),
  homework: z.boolean(),
  fees: z.boolean(),
  announcements: z.boolean(),
});

const defaultPrefs = {
  sessions: true,
  homework: true,
  fees: true,
  announcements: true,
};

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const user = await db.user.findUnique({
      where: { id: ctx.user.id },
      select: { notificationPreferences: true },
    });
    const stored = (user?.notificationPreferences ?? {}) as Partial<typeof defaultPrefs>;
    return NextResponse.json({ data: { ...defaultPrefs, ...stored } });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const parsed = prefsSchema.partial().safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError("Invalid notification preferences.", 422);
    const current = await db.user.findUnique({
      where: { id: ctx.user.id },
      select: { notificationPreferences: true },
    });
    const next = {
      ...defaultPrefs,
      ...((current?.notificationPreferences ?? {}) as Partial<typeof defaultPrefs>),
      ...parsed.data,
    };
    await db.user.update({
      where: { id: ctx.user.id },
      data: { notificationPreferences: next },
    });
    return NextResponse.json({ data: next });
  } catch (error) {
    return jsonError(error, request);
  }
}
