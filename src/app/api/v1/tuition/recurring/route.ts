import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { jsonError, readJson } from "@/lib/http";
import { requireWorkspace, WorkspaceError } from "@/lib/workspace";

const recurringTuitionSchema = z.object({
  targetType: z.enum(["CLASS", "GRADE"]),
  targetId: z.string().min(1),
  tuitionType: z.enum(["FIXED_PERIOD", "PACKAGE"]).nullable(),
  tuitionAmount: z.number().int().min(1).nullable().optional(),
  tuitionPeriodType: z.enum(["MONTH", "TERM"]).nullable().optional(),
  tuitionCredits: z.number().int().min(1).nullable().optional(),
  generateCharges: z.boolean().optional(),
  chargeDescription: z.string().trim().min(1).max(160).optional(),
  dueAt: z.iso.datetime().nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireWorkspace();
    if (!isManager(ctx.membership.role)) {
      throw new WorkspaceError("Only owners and managers can configure class or grade tuition.", 403);
    }

    const parsed = recurringTuitionSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new WorkspaceError(parsed.error.issues[0]?.message ?? "Invalid recurring tuition settings.", 422);
    }
    const data = parsed.data;

    if (data.tuitionType && !data.tuitionAmount) {
      throw new WorkspaceError("Enter the tuition amount.", 422);
    }
    if (data.tuitionType === "FIXED_PERIOD" && !data.tuitionPeriodType) {
      throw new WorkspaceError("Choose monthly or term billing.", 422);
    }

    const tuitionFields = data.tuitionType
      ? {
          tuitionType: data.tuitionType,
          tuitionAmount: data.tuitionAmount ?? null,
          tuitionPeriodType: data.tuitionType === "FIXED_PERIOD" ? (data.tuitionPeriodType ?? "MONTH") : null,
          tuitionCredits: data.tuitionType === "PACKAGE" ? (data.tuitionCredits ?? null) : null,
        }
      : {
          tuitionType: null,
          tuitionAmount: null,
          tuitionPeriodType: null,
          tuitionCredits: null,
        };

    let targetName = "";
    let learnerIds: string[] = [];

    if (data.targetType === "CLASS") {
      const existing = await db.teachingGroup.findFirst({
        where: { id: data.targetId, centerId: ctx.center.id },
        select: { id: true, name: true },
      });
      if (!existing) throw new WorkspaceError("Class not found.", 404);
      targetName = existing.name;

      await db.teachingGroup.update({
        where: { id: existing.id },
        data: tuitionFields,
      });

      if (data.generateCharges) {
        const enrolments = await db.enrolment.findMany({
          where: { centerId: ctx.center.id, groupId: existing.id, status: "ACTIVE" },
          select: { learnerId: true },
        });
        learnerIds = [...new Set(enrolments.map((item) => item.learnerId))];
      }
    } else {
      const existing = await db.grade.findFirst({
        where: { id: data.targetId, centerId: ctx.center.id },
        select: { id: true, name: true },
      });
      if (!existing) throw new WorkspaceError("Grade not found.", 404);
      targetName = existing.name;

      await db.grade.update({
        where: { id: existing.id },
        data: tuitionFields,
      });

      if (data.generateCharges) {
        const enrolments = await db.enrolment.findMany({
          where: {
            centerId: ctx.center.id,
            status: "ACTIVE",
            group: { gradeId: existing.id },
          },
          select: { learnerId: true },
        });
        learnerIds = [...new Set(enrolments.map((item) => item.learnerId))];
      }
    }

    let chargesCreated = 0;
    if (data.generateCharges && data.tuitionType && data.tuitionAmount && learnerIds.length > 0) {
      const description =
        data.chargeDescription?.trim() ||
        `${data.tuitionPeriodType === "TERM" ? "Term tuition" : "Monthly tuition"} · ${targetName}`;
      const dueDate = data.dueAt ? new Date(data.dueAt) : null;

      await db.$transaction(async (tx) => {
        for (const learnerId of learnerIds) {
          const duplicate = await tx.charge.findFirst({
            where: {
              centerId: ctx.center.id,
              learnerId,
              description,
              status: { not: "CANCELLED" },
            },
            select: { id: true },
          });
          if (duplicate) continue;

          await tx.charge.create({
            data: {
              centerId: ctx.center.id,
              learnerId,
              description,
              amount: data.tuitionAmount!,
              dueAt: dueDate,
              source: data.targetType === "CLASS" ? "CLASS_RECURRING" : "GRADE_RECURRING",
            },
          });
          chargesCreated += 1;
        }

        await recordAudit(
          {
            centerId: ctx.center.id,
            actorId: ctx.user.id,
            entityType: data.targetType === "CLASS" ? "TeachingGroup" : "Grade",
            entityId: data.targetId,
            action: "tuition.created",
            after: { ...tuitionFields, chargesCreated, description },
          },
          tx,
        );
      });
    }

    return NextResponse.json({ data: { saved: true, chargesCreated } });
  } catch (error) {
    return jsonError(error);
  }
}
