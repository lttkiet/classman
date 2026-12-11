import { NextResponse } from "next/server";
import { verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

const exportVerifySchema = z.object({
  password: z.string().min(1, "Enter your password to export workspace data."),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    if (!isManager(ctx.membership.role)) {
      throw new WorkspaceError("Only managers can export workspace data.", 403);
    }

    const parsed = exportVerifySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Enter your password to export workspace data.", 422);
    }

    const account = await db.account.findFirst({
      where: { userId: ctx.user.id, providerId: "credential" },
      select: { password: true },
    });
    if (!account?.password || !(await verifyPassword({ hash: account.password, password: parsed.data.password }))) {
      throw new WorkspaceError("Incorrect password.", 403);
    }

    const [center, grades, classes, students, sessions] = await Promise.all([
      db.center.findUnique({ where: { id: ctx.center.id } }),
      db.grade.findMany({ where: { centerId: ctx.center.id } }),
      db.teachingGroup.findMany({ where: { centerId: ctx.center.id } }),
      db.learner.findMany({ where: { centerId: ctx.center.id } }),
      db.teachingSession.findMany({ where: { centerId: ctx.center.id } }),
    ]);

    await recordAudit({
      centerId: ctx.center.id,
      actorId: ctx.user.id,
      entityType: "Center",
      entityId: ctx.center.id,
      action: "workspace.exported",
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      center,
      grades,
      classes,
      students,
      sessions,
    };
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="classman-workspace-export.json"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
