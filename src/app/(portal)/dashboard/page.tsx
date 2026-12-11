import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  BookOpenCheck,
  CalendarCheck2,
  ClipboardList,
  GraduationCap,
  MessageSquareText,
  ReceiptText,
  UsersRound,
} from "lucide-react";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { isManager } from "@/lib/access";
import { groupAccessWhere, learnerAccessWhere } from "@/lib/access-scope";
import { requireWorkspace } from "@/lib/workspace";
import { formatDateTime, formatDayKey, formatMoney, formatShortDate, formatTime } from "@/lib/format";
import { translate } from "@/lib/i18n";
import type { Language } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const activityLabels: Record<string, string> = {
  "attendance.saved": "Attendance updated",
  "homework.updated": "Homework updated",
  "enrolment.updated": "Enrollment updated",
  "enrolment.ended": "Enrollment ended",
  "material.added": "Material added",
  "material.deleted": "Material removed",
  "parent_contact.created": "Parent contact added",
  "parent_contact.updated": "Parent contact updated",
  "parent_contact.deleted": "Parent contact removed",
  "schedule.ended": "Schedule ended",
  "schedule.generated": "Lessons generated",
  "staff.role_changed": "Staff role changed",
  "staff.deactivated": "Staff access removed",
  "payment.recorded": "Payment recorded",
  "payment.reversed": "Payment reversed",
  "charge.created": "Charge added",
  "charge.cancelled": "Charge cancelled",
  "tuition.created": "Tuition set up",
  "message.sent": "Message sent",
  "session.deleted": "Session removed",
  "cover.granted": "Cover teacher assigned",
  "cover.removed": "Cover teacher removed",
  "session.completed": "Session completed",
  "transfer.accepted": "Transfer accepted",
};

export default async function DashboardPage() {
  const ctx = await requireWorkspace();
  const timezone = ctx.center.timezone;
  const currency = ctx.center.currency;
  const languageCookie = (await cookies()).get("teach-language")?.value;
  const language: Language = languageCookie === "vi" ? "vi" : "en";
  const t = (text: string, values?: Record<string, string | number>) =>
    translate(language, text, values);
  const now = new Date();
  const today = formatDayKey(now, timezone);
  const manager = isManager(ctx.membership.role);
  const learnerScope = manager ? {} : learnerAccessWhere(ctx.user.id);
  const groupScope = manager ? {} : groupAccessWhere(ctx.user.id);
  const sessionScope = manager
    ? {}
    : { OR: [{ teacherId: ctx.user.id }, { covers: { some: { teacherId: ctx.user.id } } }] };

  const [learnerCount, groupCount, sessions, openHomework, feeRows, recentActivity] = await Promise.all([
    db.learner.count({ where: { centerId: ctx.center.id, status: "ACTIVE", ...learnerScope } }),
    db.teachingGroup.count({ where: { centerId: ctx.center.id, status: "ACTIVE", ...groupScope } }),
    db.teachingSession.findMany({
      where: {
        centerId: ctx.center.id,
        startsAt: { gte: new Date(now.getTime() - 12 * 3600000) },
        status: { not: "CANCELLED" },
        ...sessionScope,
      },
      include: {
        group: { select: { id: true, name: true } },
        teacher: { select: { id: true, name: true } },
        participants: { select: { attendance: true, learner: { select: { id: true, name: true } } } },
        covers: { include: { teacher: { select: { name: true } } } },
      },
      orderBy: { startsAt: "asc" },
      take: 30,
    }),
    db.assignmentTarget.findMany({
      where: {
        status: { not: "COMPLETED" },
        assignment: { centerId: ctx.center.id },
        ...(manager ? {} : { learner: learnerAccessWhere(ctx.user.id) }),
      },
      include: {
        learner: { select: { id: true, name: true } },
        assignment: { select: { id: true, title: true, dueAt: true } },
      },
      orderBy: [{ assignment: { dueAt: "asc" } }, { createdAt: "desc" }],
      take: 6,
    }),
    manager
      ? db.charge.findMany({
          where: { centerId: ctx.center.id, status: { not: "CANCELLED" } },
          include: { allocations: { include: { payment: { select: { reversedAt: true } } } } },
        })
      : db.charge.findMany({
          where: { centerId: ctx.center.id, status: { not: "CANCELLED" }, learner: learnerAccessWhere(ctx.user.id) },
          include: { allocations: { include: { payment: { select: { reversedAt: true } } } } },
        }),
    db.auditEvent.findMany({
      where: {
        centerId: ctx.center.id,
        action: { in: Object.keys(activityLabels) },
        ...(manager ? {} : { actorId: ctx.user.id }),
      },
      select: {
        id: true,
        actorId: true,
        action: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ]);

  const todaySessions = sessions.filter((session) => formatDayKey(session.startsAt, timezone) === today);
  const upcoming = sessions.filter((session) => session.startsAt >= now).slice(0, 5);
  const outstanding = feeRows.reduce((total, charge) => {
    const paid = charge.allocations
      .filter((allocation) => !allocation.payment.reversedAt)
      .reduce((sum, allocation) => sum + allocation.amount, 0);
    return total + Math.max(0, charge.amount - paid);
  }, 0);
  const overdue = feeRows.some((charge) => {
    const paid = charge.allocations
      .filter((allocation) => !allocation.payment.reversedAt)
      .reduce((sum, allocation) => sum + allocation.amount, 0);
    return charge.dueAt !== null && charge.dueAt < now && charge.amount > paid;
  });

  // Needs attention: time-sensitive items requiring a decision now.
  const unmarkedSessions = todaySessions.filter((session) =>
    session.participants.some((participant) => participant.attendance === "NOT_MARKED"),
  );
  const overdueHomework = openHomework.filter(
    (target) => target.assignment.dueAt && new Date(target.assignment.dueAt) < now,
  );
  const overdueFeeCount = feeRows.filter((charge) => {
    const paid = charge.allocations
      .filter((allocation) => !allocation.payment.reversedAt)
      .reduce((sum, allocation) => sum + allocation.amount, 0);
    return charge.dueAt !== null && charge.dueAt < now && charge.amount > paid;
  }).length;
  const needsAttentionCount = unmarkedSessions.length + overdueHomework.length + overdueFeeCount;

  const quickActions = [
    { label: t("Timetable"), href: "/timetable", icon: CalendarCheck2 },
    { label: t("Students"), href: "/students", icon: GraduationCap },
    { label: t("Homework"), href: "/homework", icon: ClipboardList },
    { label: t("Messages"), href: "/messages", icon: MessageSquareText },
  ];
  const stats = [
    {
      label: t("Active students"),
      value: learnerCount,
      hint: t("Students you can teach"),
      icon: GraduationCap,
      tone: "var(--green-soft)",
      color: "var(--green)",
      href: "/students",
    },
    {
      label: t("Classes"),
      value: groupCount,
      hint: t("Your current classes"),
      icon: UsersRound,
      tone: "var(--yellow-soft)",
      color: "#bd8642",
      href: "/classes",
    },
    {
      label: t("Sessions today"),
      value: todaySessions.length,
      hint: t("Lessons on your calendar"),
      icon: CalendarCheck2,
      tone: "var(--blue-soft)",
      color: "#5d8198",
      href: "/timetable",
    },
    {
      label: t("Outstanding balance"),
      value: outstanding,
      money: true,
      hint: overdue ? t("Includes overdue charges") : t("Across your students"),
      icon: ReceiptText,
      tone: "var(--coral-soft)",
      color: "var(--coral)",
      href: "/fees",
    },
  ];

  return (
    <main className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{ctx.center.name}</div>
          <h1>{t("Today")}</h1>
        </div>
        <div className="text-sm font-medium text-muted-foreground">{formatShortDate(now, language, timezone)}</div>
      </div>

      <section className="quick-actions" aria-label={t("Quick actions")}>
        <div className="quick-action-grid">
          {quickActions.map(({ label, href, icon: Icon }) => (
            <Link className="quick-action" key={href} href={href}>
              <span className="quick-action-icon"><Icon size={17} aria-hidden="true" /></span>
              <span className="quick-action-label">{label}</span>
              <ArrowUpRight size={14} className="quick-action-arrow" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <section className="stats-grid">
        {stats.map(({ label, value, hint, icon: Icon, tone, color, href, money: isMoney }) => (
          <Card asChild className="stat-card" key={label}><Link href={href}>
            <div className="stat-top">
              <span className="stat-label">{label}</span>
              <div className="stat-icon" style={{ color, background: tone }}>
                <Icon size={16} />
              </div>
            </div>
            <div className="stat-value">{isMoney ? formatMoney(Number(value), currency, language) : value}</div>
            <div className="stat-foot">
              {hint}
              <ArrowUpRight size={12} aria-hidden="true" />
            </div>
          </Link></Card>
        ))}
      </section>

      {needsAttentionCount > 0 && (
        <section className="panel needs-attention">
          <div className="panel-header">
            <div>
              <div className="panel-title">{t("Needs your attention")}</div>
            </div>
          </div>
          <div className="attention-list">
            {unmarkedSessions.length > 0 && (
              <div className="attention-item attention-attendance">
                <span className="attention-dot"></span>
                <div>
                  <div className="attention-title">{t("Attendance not yet marked")}</div>
                  <div className="attention-meta">
                    {unmarkedSessions.map((session) => session.title).join(", ")}{" "}
                    {t("{count} session{s} awaiting attendance", { count: unmarkedSessions.length, s: unmarkedSessions.length === 1 ? "" : "s" })}
                  </div>
                </div>
                <Link href="/timetable" className="attention-link">{t("Mark attendance →")}</Link>
              </div>
            )}
            {overdueHomework.length > 0 && (
              <div className="attention-item attention-homework">
                <span className="attention-dot"></span>
                <div>
                  <div className="attention-title">{t("Overdue homework")}</div>
                  <div className="attention-meta">
                    {overdueHomework.map((target) => target.assignment.title).join(", ")}{" "}
                    {t("{count} assignment{s} past due", { count: overdueHomework.length, s: overdueHomework.length === 1 ? "" : "s" })}
                  </div>
                </div>
                <Link href="/homework" className="attention-link">{t("Review →")}</Link>
              </div>
            )}
            {overdueFeeCount > 0 && (
              <div className="attention-item attention-fees">
                <span className="attention-dot"></span>
                <div>
                  <div className="attention-title">{t("Overdue fees")}</div>
                  <div className="attention-meta">
                    {t("{count} charge{s} past due", { count: overdueFeeCount, s: overdueFeeCount === 1 ? "" : "s" })}
                  </div>
                </div>
                <Link href="/fees" className="attention-link">{t("View charges →")}</Link>
              </div>
            )}
          </div>
        </section>
      )}

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">{t("Today at the center")}</div>
            </div>
            <Link className="text-link inline-flex shrink-0 items-center gap-1 whitespace-nowrap" href="/timetable">
              {t("Timetable")} <ArrowUpRight size={12} aria-hidden="true" />
            </Link>
          </div>
          <div className="session-list">
            {todaySessions.length > 0 ? todaySessions.map((session) => (
              <Link className="session-row" href={`/sessions/${session.id}`} key={session.id}>
                <div className="session-time">{formatTime(session.startsAt, language, timezone)}</div>
                <div className="session-divider" style={{ background: session.groupId ? "#e9bd6a" : "#82b393" }} />
                <div className="session-details">
                  <div className="session-title">{session.title}</div>
                  <div className="session-meta">
                    {session.group?.name ?? t("Study session")} · {formatTime(session.startsAt, language, timezone)}–{formatTime(session.endsAt, language, timezone)}
                    {session.covers.length ? ` · ${t("Cover: {name}", { name: session.covers[0].teacher.name })}` : ""}
                  </div>
                  <div className="agenda-students">
                    {session.participants.map((participant) => participant.learner.name).join(", ") || t("No students selected")}
                  </div>
                </div>
                <span className="session-tag">{session.teacher.name.split(" ")[0]}</span>
              </Link>
            )) : (
              <div className="empty-state" style={{ minHeight: 150 }}>
                <div className="empty-title">{t("Nothing scheduled today")}</div>
                <Link href="/timetable" className="text-link">{t("+ Session")}</Link>
              </div>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">{t("Homework to follow up")}</div>
            </div>
            <Link className="text-link" href="/homework">{t("See all")}</Link>
          </div>
          <div className="task-list">
            {openHomework.length > 0 ? openHomework.map((target) => (
              <Link className="task-row" href={`/students/${target.learner.id}`} key={target.id}>
                <div
                  className="task-dot"
                  style={{
                    background:
                      target.assignment.dueAt && target.assignment.dueAt < now ? "#df7662" : "#e9b553",
                  }}
                />
                <div>
                  <div className="task-title">{target.assignment.title}</div>
                  <div className="task-meta">
                    {target.learner.name}
                    {target.assignment.dueAt
                      ? ` · ${t("Due {date}", { date: formatShortDate(target.assignment.dueAt, language, timezone) })}`
                      : ` · ${t("No due date")}`}
                  </div>
                </div>
              </Link>
            )) : (
              <div className="empty-state" style={{ minHeight: 150 }}>
                <div className="empty-title">{t("All caught up")}</div>
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="dashboard-grid dashboard-bottom-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">{t("Coming up next")}</div>
            </div>
            <Link className="text-link" href="/timetable">{t("Full timetable →")}</Link>
          </div>
          <div className="agenda-list">
            {upcoming.length > 0 ? upcoming.map((session) => (
              <Link className="agenda-row" href={`/sessions/${session.id}`} key={session.id}>
                <div className="agenda-time">
                  <strong>{formatTime(session.startsAt, language, timezone)}</strong>
                  <span>{formatShortDate(session.startsAt, language, timezone)}</span>
                </div>
                <div className={`agenda-stripe ${session.groupId ? "class" : "study"}`} />
                <div className="agenda-copy">
                  <div className="agenda-title">{session.title}</div>
                  <div className="agenda-meta">
                    {session.group?.name ?? t("Study session")} · {session.teacher.name}
                  </div>
                  <div className="agenda-students">
                    {session.participants.map((participant) => participant.learner.name).join(", ") || t("No students selected")}
                  </div>
                </div>
                <Badge variant="secondary">{t(session.status.toLowerCase())}</Badge>
              </Link>
            )) : (
              <div className="empty-state">
                <div className="empty-icon"><BookOpenCheck size={19} /></div>
                <div className="empty-title">{t("No upcoming sessions")}</div>
                <Link href="/timetable" className="text-link">{t("+ Session")}</Link>
              </div>
            )}
          </div>
        </section>

        <section className="panel" aria-labelledby="recent-activity-title">
          <div className="panel-header">
            <div>
              <h2 className="panel-title" id="recent-activity-title">{t("Recent activity")}</h2>
            </div>
          </div>
          {recentActivity.length > 0 ? (
            <ol className="activity-list">
              {recentActivity.map((event) => (
                <li className="activity-item" key={event.id}>
                  <span className="activity-icon" aria-hidden="true"><Activity size={14} /></span>
                  <div className="activity-copy">
                    <p>
                      <strong>{event.actorId === ctx.user.id ? t("You") : event.actor?.name ?? t("System")}</strong>{" "}
                      {t(activityLabels[event.action])}
                    </p>
                    <time dateTime={event.createdAt.toISOString()}>
                      {formatDateTime(event.createdAt, language, timezone)}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="activity-empty">{t("No activity yet")}</div>
          )}
        </section>
      </div>
    </main>
  );
}
