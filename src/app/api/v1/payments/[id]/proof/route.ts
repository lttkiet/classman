import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { learnerAccessWhere } from "@/lib/access-scope";
import { jsonError } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await params;
    const manager = isManager(ctx.membership.role);
    const payment = await db.payment.findFirst({
      where: {
        id,
        centerId: ctx.center.id,
        ...(manager ? {} : { learner: learnerAccessWhere(ctx.user.id) }),
      },
      select: { proofFileName: true, proofContentType: true, proofData: true },
    });
    if (!payment || !payment.proofData || !payment.proofContentType) {
      throw new WorkspaceError("Payment proof not found.", 404);
    }
    return new Response(Buffer.from(payment.proofData), {
      headers: {
        "Content-Type": payment.proofContentType,
        "Content-Disposition": `inline; filename="${(payment.proofFileName ?? "proof").replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    return jsonError(error, request);
  }
}
