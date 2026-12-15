import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { jsonError } from "@/lib/http";
import { readEnumParam } from "@/lib/pagination";
import { enforceUserRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { requireWorkspace } from "@/lib/workspace";

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^\s*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\r\n");
}

export async function GET(request: Request) {
  try {
    const ctx = await requireWorkspace();
    enforceUserRateLimit("fees.export", RATE_LIMITS.feesExport, ctx.user.id);
    const kind = readEnumParam(request, "type", ["charges", "payments"] as const) ?? "charges";
    const manager = isManager(ctx.membership.role);
    const learnerFilter = manager ? {} : { learner: learnerAccessWhere(ctx.user.id) };

    let csv = "";
    if (kind === "payments") {
      const payments = await db.payment.findMany({
        where: { centerId: ctx.center.id, ...learnerFilter },
        include: { learner: { select: { name: true } }, recordedBy: { select: { name: true } } },
        orderBy: { recordedAt: "desc" },
        take: 5000,
      });
      csv = toCsv(
        ["ID", "Student", "Amount", "Method", "Reference", "Recorded At", "Recorded By", "Reversed At", "Reversal Reason"],
        payments.map((p) => [
          p.id,
          p.learner.name,
          p.amount,
          p.method,
          p.reference,
          p.recordedAt.toISOString(),
          p.recordedBy.name,
          p.reversedAt?.toISOString() ?? "",
          p.reversalReason ?? "",
        ]),
      );
    } else {
      const charges = await db.charge.findMany({
        where: { centerId: ctx.center.id, ...learnerFilter },
        include: { learner: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 5000,
      });
      csv = toCsv(
        ["ID", "Student", "Description", "Amount", "Status", "Source", "Due At", "Created At", "Cancelled At"],
        charges.map((c) => [
          c.id,
          c.learner.name,
          c.description,
          c.amount,
          c.status,
          c.source ?? "",
          c.dueAt?.toISOString() ?? "",
          c.createdAt.toISOString(),
          c.cancelledAt?.toISOString() ?? "",
        ]),
      );
    }

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="classman-${kind}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
