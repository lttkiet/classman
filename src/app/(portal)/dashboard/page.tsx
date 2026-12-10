import Link from "next/link";
import {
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
import { translate } from "@/lib/i18n";
import type { Language } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const time = (date: Date, language: Language) =>
  new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);

const shortDate = (date: Date, language: Language) =>
  new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);

const dayKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const money = (value: number) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);

export default async function DashboardPage() {
  const ctx = await requireWorkspace();
  const languageCookie = (await cookies()).get("teach-language")?.value;
  const language: Language = languageCookie === "vi" ? "vi" : "en";
  const t = (text: string, values?: Record<string, string | number>) =>
    translate(language, text, values);
  const now = new Date();
  const today = dayKey(now);
  const manager = isManager(ctx.membership.role);
  const learnerScope = manager ? {} : learnerAccessWhere(ctx.user.id);
  const groupScope = manager ? {} : groupAccessWhere(ctx.user.id);
  const sessionScope = manager
    ? {}
    : { OR: [{ teacherId: ctx.user.id }, { covers: { some: { teacherId: ctx.user.id } } }] };

  const [learnerCount, groupCount, sessions, openHomework, feeRows] = await Promise.all([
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
  ]);

  const todaySessions = sessions.filter((session) => dayKey(session.startsAt) === today);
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

  const greeting = new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en", {
    weekday: "long",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(now);
  const firstName = ctx.user.name.split(" ")[0];
  const quickActions = [
    { label: t("Open timetable"), href: "/timetable", icon: CalendarCheck2 },
    { label: t("Browse students"), href: "/learners", icon: GraduationCap },
    { label: t("Review homework"), href: "/assignments", icon: ClipboardList },
    { label: t("Open messages"), href: "/messages", icon: MessageSquareText },
  ];
  const stats = [
    {
      label: t("Active students"),
      value: learnerCount,
      hint: t("Students you can teach"),
      icon: GraduationCap,
      tone: "#eaf4ee",
      color: "#4d8967",
      href: "/learners",
    },
    {
      label: t("Classes"),
      value: groupCount,
      hint: t("Your current classes"),
      icon: UsersRound,
      tone: "#fff5e2",
      color: "#bd8642",
      href: "/groups",
    },
    {
      label: t("Sessions today"),
      value: todaySessions.length,
      hint: t("Lessons on your calendar"),
      icon: CalendarCheck2,
      tone: "#eef4f8",
      color: "#5d8198",
      href: "/timetable",
    },
    {
      label: t("Outstanding fees"),
      value: outstanding,
      money: true,
      hint: overdue ? t("Some charges are overdue") : t("Across your students"),
      icon: ReceiptText,
      tone: "#fff0eb",
      color: "#d4775f",
      href: "/fees",
    },
  ];

  return (
    <main className="page-content">
      <section className="dashboard-hero">
        <div className="hero-copy">
          <div className="hero-kicker">
            {greeting} · {ctx.center.name}
          </div>
          <h1 className="hero-title">
            {t("A good day to make progress, {name}.", { name: firstName })}
          </h1>
          <p className="hero-text">
            {t("Today at a glance: {sessions} scheduled · {attention} need attention.", {
              sessions: todaySessions.length,
              attention: needsAttentionCount,
            })}
          </p>
        </div>
        <div className="hero-date">{shortDate(now, language)}</div>
      </section>

      <section className="quick-actions" aria-labelledby="quick-actions-title">
        <h2 id="quick-actions-title" className="quick-actions-title">{t("Quick actions")}</h2>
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
            <div className="stat-value">{isMoney ? money(Number(value)) : value}</div>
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
              <p className="panel-subtitle">{t("Time-sensitive items that need a decision from you.")}</p>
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
                <Link href="/assignments" className="attention-link">{t("Review →")}</Link>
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
              <div className="panel-title">{t("Today at the centre")}</div>
              <p className="panel-subtitle">{t("Every lesson and study session, with its real date and time.")}</p>
            </div>
            <Link className="text-link" href="/timetable">
              {t("Open timetable")} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} />
            </Link>
          </div>
          <div className="session-list">
            {todaySessions.length > 0 ? todaySessions.map((session) => (
              <Link className="session-row" href={`/sessions/${session.id}`} key={session.id}>
                <div className="session-time">{time(session.startsAt, language)}</div>
                <div className="session-divider" style={{ background: session.groupId ? "#e9bd6a" : "#82b393" }} />
                <div className="session-details">
                  <div className="session-title">{session.title}</div>
                  <div className="session-meta">
                    {session.group?.name ?? t("Study session")} · {time(session.startsAt, language)}–{time(session.endsAt, language)}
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
                <div className="empty-copy">{t("Create a one-off study session or add a weekly class pattern.")}</div>
                <Link href="/timetable" className="text-link">{t("Open timetable →")}</Link>
              </div>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">{t("Homework to follow up")}</div>
              <p className="panel-subtitle">{t("Completion is tracked per student.")}</p>
            </div>
            <Link className="text-link" href="/assignments">{t("See all")}</Link>
          </div>
          <div className="task-list">
            {openHomework.length > 0 ? openHomework.map((target) => (
              <Link className="task-row" href={`/learners/${target.learner.id}`} key={target.id}>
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
                      ? ` · ${t("Due {date}", { date: shortDate(target.assignment.dueAt, language) })}`
                      : ` · ${t("No due date")}`}
                  </div>
                </div>
              </Link>
            )) : (
              <div className="empty-state" style={{ minHeight: 150 }}>
                <div className="empty-title">{t("All caught up")}</div>
                <div className="empty-copy">{t("There is no open homework to follow up on.")}</div>
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">{t("Coming up next")}</div>
            <p className="panel-subtitle">{t("The next lessons in your workspace.")}</p>
          </div>
          <Link className="text-link" href="/timetable">{t("Full timetable →")}</Link>
        </div>
        <div className="agenda-list">
          {upcoming.length > 0 ? upcoming.map((session) => (
            <Link className="agenda-row" href={`/sessions/${session.id}`} key={session.id}>
              <div className="agenda-time">
                <strong>{time(session.startsAt, language)}</strong>
                <span>{shortDate(session.startsAt, language)}</span>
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
              <div className="empty-title">{t("A little breathing room")}</div>
              <div className="empty-copy">{t("No upcoming sessions yet. Add one when your next lesson is ready.")}</div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
