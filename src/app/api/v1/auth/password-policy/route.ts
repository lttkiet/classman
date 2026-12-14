import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { normalizePasswordPolicy } from "@/lib/password-policy";

export async function GET(request: Request) {
  try {
    const center = await db.center.findFirst({
      where: { singleton: true },
      select: {
        passwordMinLength: true,
        passwordRequireUppercase: true,
        passwordRequireLowercase: true,
        passwordRequireNumber: true,
        passwordRequireSpecial: true,
      },
    });
    return NextResponse.json({ data: normalizePasswordPolicy(center) });
  } catch (error) {
    return jsonError(error, request);
  }
}
