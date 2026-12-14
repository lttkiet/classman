import { NextResponse } from "next/server";
import { isManager } from "@/lib/access";
import { db } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { centerSchema } from "@/lib/validation";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const [center, members] = await Promise.all([
      db.center.findUnique({ where: { id: ctx.center.id } }),
      db.membership.count({ where: { centerId: ctx.center.id } }),
    ]);
    return NextResponse.json({ data: { center, members, managerCount: await db.membership.count({ where: { centerId: ctx.center.id, role: { in: ["OWNER", "MANAGER"] } } }) } });
  } catch (error) {
    return jsonError(error, request);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireWorkspace();
    const managers = await db.membership.count({ where: { centerId: ctx.center.id, role: { in: ["OWNER", "MANAGER"] } } });
    if (!isManager(ctx.membership.role) && managers > 0) throw new WorkspaceError("Only managers can change workspace settings.", 403);
    const parsed = centerSchema.partial().safeParse(await readJson(request));
    if (!parsed.success) throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid workspace settings.", 422);
    const touchesPasswordPolicy =
      parsed.data.passwordMinLength !== undefined ||
      parsed.data.passwordRequireUppercase !== undefined ||
      parsed.data.passwordRequireLowercase !== undefined ||
      parsed.data.passwordRequireNumber !== undefined ||
      parsed.data.passwordRequireSpecial !== undefined;
    if (touchesPasswordPolicy && ctx.membership.role !== "OWNER") {
      throw new WorkspaceError("Only the center owner can change password requirements.", 403);
    }
    const center = await db.center.update({ where: { id: ctx.center.id }, data: parsed.data });
    return NextResponse.json({ data: center });
  } catch (error) {
    return jsonError(error, request);
  }
}
