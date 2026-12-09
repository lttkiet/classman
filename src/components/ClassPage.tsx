"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, CalendarDays, Check, FileText, Plus, Trash2, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";

type ClassDetail = {
  id: string; name: string; subject: string | null; level: string | null; description: string | null; status: string;
  mainTeacher: { id: string; name: string; email: string } | null;
  grade: { name: string } | null;
  enrolments: { id: string; status: string; startDate: string; endDate: string | null; subject: string | null; learner: { id: string; name: string; level: string | null }; tuitionPlan: { type: string; amount: number; credits: number | null } | null }[];
  schedulePatterns: { id: string; weekdays: string; startTime: string; endTime: string; effectiveFrom: string; effectiveTo: string | null; active: boolean; generatedThrough: string | null }[];
  sessions: { id: string; title: string; startsAt: string; endsAt: string; status: string; teacher: { name: string }; participants: { learner: { name: string } }[]; covers: { teacher: { name: string } }[] }[];
  materials: { id: string; title: string; url: string | null; createdAt: string }[];
  documents: { id: string; title: string; fileName: string }[];
};

type Learner = { id: string; name: string; level: string | null };

const date = (value: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
const weekdays = [1, 2, 3, 4, 5, 6, 7];
const weekdayLabel: Record<number, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };

export function ClassPage({ groupId }: { groupId: string }) {
  const { t } = useLanguage();
  const [data, setData] = useState<ClassDetail | null>(null);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState<number[]>([1, 3]);
  const [patternStart, setPatternStart] = useState("17:00");
  const [patternEnd, setPatternEnd] = useState("18:30");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [response, learnersResponse] = await Promise.all([fetch(`/api/v1/classes/${groupId}`, { cache: "no-store" }), fetch("/api/v1/learners", { cache: "no-store" })]);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load this class.");
      setData(result.data);
      if (learnersResponse.ok) setLearners((await learnersResponse.json()).data ?? []);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load this class."); }
    finally { setLoading(false); }
  }, [groupId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function enrol(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = String(form.get("amount") ?? "").trim();
    const credits = String(form.get("credits") ?? "").trim();
    const type = String(form.get("tuitionType") ?? "");
    const response = await fetch("/api/v1/enrolments", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        learnerId: form.get("learnerId"), groupId, startDate: form.get("startDate") ? new Date(`${String(form.get("startDate"))}T00:00:00+07:00`).toISOString() : undefined,
        tuitionType: type || undefined, amount: amount ? Number(amount) : undefined, credits: credits ? Number(credits) : undefined,
      }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not enrol this student."); else { (event.target as HTMLFormElement).reset(); setNotice(t("Student enrolled.")); await load(); }
  }

  async function removeEnrolment(id: string, name: string) {
    if (!window.confirm(t("End {name}'s enrolment in this class?", { name }))) return;
    const response = await fetch(`/api/v1/enrolments/${id}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not end this enrolment."); else { setNotice(t("Enrolment ended.")); await load(); }
  }

  async function addPattern(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/schedule-patterns", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId, weekdays: days, startTime: patternStart, endTime: patternEnd,
        effectiveFrom: new Date(`${String(form.get("effectiveFrom"))}T00:00:00+07:00`).toISOString(),
      }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not save the schedule."); else { setNotice(t("Weekly schedule saved and lessons generated.")); await load(); }
  }

  async function generate(id: string) {
    const response = await fetch(`/api/v1/schedule-patterns/${id}/generate`, { method: "POST" });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not generate lessons."); else { setNotice(t("Lessons generated: {count}. Overlap conflicts skipped: {conflicts}.", { count: result.data.created, conflicts: result.data.conflicts })); await load(); }
  }

  async function skipDate(event: FormEvent<HTMLFormElement>, patternId: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch(`/api/v1/schedule-patterns/${patternId}/exceptions`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: new Date(`${String(form.get("date"))}T00:00:00+07:00`).toISOString(), reason: form.get("reason") || null }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not skip this date."); else { setNotice(t("Date skipped.")); await load(); }
  }

  async function addMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/materials", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: form.get("title"), url: form.get("url") || null, groupId }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not add material."); else { (event.target as HTMLFormElement).reset(); setNotice(t("Material added.")); await load(); }
  }

  if (loading) return <main className="page-content"><div className="panel empty-state"><div className="empty-title">{t("Loading class…")}</div></div></main>;
  if (!data) return <main className="page-content"><div className="auth-error">{t(error || "Class not found.")}</div><Link href="/groups" className="text-link">{t("Back to classes")}</Link></main>;

  return <main className="page-content">
    <div className="page-heading">
      <div><Link href="/groups" className="text-link">← {t("Classes")}</Link><div className="eyebrow">{data.subject ?? t("Class")} {data.level ? `· ${data.level}` : ""}</div><h1>{data.name}</h1><p>{data.mainTeacher ? t("Main teacher: {name}", { name: data.mainTeacher.name }) : t("No main teacher assigned")} · {data.enrolments.filter((item) => item.status === "ACTIVE").length} {t("active students")}</p></div>
      <div className="lesson-actions"><Link href={`/transfers?class=${groupId}`} className="button-secondary"><ArrowRightLeft size={14} />{t("Transfer class")}</Link></div>
    </div>
    {error && <div className="auth-error" role="alert">{t(error)}<button className="button-quiet" onClick={() => setError("")}><X size={13} /></button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    <div className="dashboard-grid" style={{ gridTemplateColumns: "minmax(0,1.2fr) minmax(300px,.8fr)", alignItems: "start" }}>
      <div style={{ display: "grid", gap: 18 }}>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Roster")}</div><p className="panel-subtitle">{t("The roster comes from active enrolments. Ending an enrolment keeps its history.")}</p></div><span className="badge">{data.enrolments.filter((item) => item.status === "ACTIVE").length}</span></div>
          <div className="table-wrap"><table className="data-table"><thead><tr><th>{t("Student")}</th><th>{t("Started")}</th><th>{t("Tuition")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{data.enrolments.map((enrolment) => <tr key={enrolment.id}><td><Link href={`/learners/${enrolment.learner.id}`} className="person-name">{enrolment.learner.name}</Link></td><td>{date(enrolment.startDate)}</td><td>{enrolment.tuitionPlan ? `${t(enrolment.tuitionPlan.type === "PACKAGE" ? "Package" : "Fixed period")} · ${enrolment.tuitionPlan.credits ?? ""}` : t("Not set")}</td><td><span className={`badge ${enrolment.status === "ACTIVE" ? "" : "muted"}`}>{t(enrolment.status.toLowerCase())}</span></td><td>{enrolment.status === "ACTIVE" && <button className="table-action" onClick={() => void removeEnrolment(enrolment.id, enrolment.learner.name)} aria-label={t("End enrolment")}><Trash2 size={13} /></button>}</td></tr>)}</tbody></table></div>
          <form className="inline-form roster-form" onSubmit={(event) => void enrol(event)}>
            <select name="learnerId" required><option value="">{t("Add a student…")}</option>{learners.filter((learner) => !data.enrolments.some((enrolment) => enrolment.learner.id === learner.id && enrolment.status === "ACTIVE")).map((learner) => <option key={learner.id} value={learner.id}>{learner.name}</option>)}</select>
            <input name="startDate" type="date" aria-label={t("Start date")} />
            <select name="tuitionType" aria-label={t("Tuition plan")}><option value="">{t("No tuition plan yet")}</option><option value="FIXED_PERIOD">{t("Fixed period")}</option><option value="PACKAGE">{t("Prepaid package")}</option></select>
            <input name="amount" type="number" min="0" placeholder={t("Amount")} aria-label={t("Amount")} />
            <input name="credits" type="number" min="0" placeholder={t("Credits")} aria-label={t("Credits")} />
            <button className="button-primary"><Plus size={13} />{t("Enrol")}</button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Upcoming lessons")}</div><p className="panel-subtitle">{t("Lessons generated from the weekly pattern, plus one-off sessions.")}</p></div></div>
          <div className="agenda-list">{data.sessions.map((session) => <Link href={`/sessions/${session.id}`} key={session.id} className="agenda-row"><div className="agenda-time"><strong>{new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(session.startsAt))}</strong><span>{date(session.startsAt)}</span></div><div className={`agenda-stripe ${session.status === "CANCELLED" ? "cancelled" : "class"}`} /><div className="agenda-copy"><div className="agenda-title">{session.title}</div><div className="agenda-meta">{session.teacher.name}{session.covers.length ? ` · ${t("Cover: {name}", { name: session.covers[0].teacher.name })}` : ""}</div><div className="agenda-students">{session.participants.map((participant) => participant.learner.name).join(", ") || t("No students")}</div></div><span className={`badge ${session.status === "CANCELLED" ? "warn" : "muted"}`}>{t(session.status.toLowerCase())}</span></Link>)}{!data.sessions.length && <div className="empty-state"><div className="empty-title">{t("No lessons scheduled yet")}</div><div className="empty-copy">{t("Set a weekly pattern to generate the next eight weeks.")}</div></div>}</div>
        </section>
      </div>

      <div style={{ display: "grid", gap: 18 }}>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Weekly schedule")}</div><p className="panel-subtitle">{t("Recurring lessons generate for a rolling eight-week horizon.")}</p></div><CalendarDays size={17} color="var(--green)" /></div>
          <div className="record-panel">{data.schedulePatterns.map((pattern) => <div className="schedule-pattern" key={pattern.id}><div><strong>{pattern.weekdays.split(",").map((day) => weekdayLabel[Number(day)]).join(" · ")} · {pattern.startTime}–{pattern.endTime}</strong><span>{t("From {date}", { date: date(pattern.effectiveFrom) })}{pattern.generatedThrough ? ` · ${t("Generated through {date}", { date: date(pattern.generatedThrough) })}` : ""}</span></div><div className="lesson-actions"><button className="button-secondary" onClick={() => void generate(pattern.id)}>{t("Generate")}</button></div><form className="inline-form skip-form" onSubmit={(event) => void skipDate(event, pattern.id)}><input name="date" type="date" required aria-label={t("Date to skip")} /><input name="reason" placeholder={t("Reason")} /><button className="button-secondary">{t("Skip date")}</button></form></div>)}{!data.schedulePatterns.length && <p className="empty-copy">{t("No recurring schedule yet.")}</p>}
            <form className="schedule-form" onSubmit={(event) => void addPattern(event)}>
              <div className="day-picker">{weekdays.map((day) => <button type="button" key={day} aria-pressed={days.includes(day)} className={days.includes(day) ? "active" : ""} onClick={() => setDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day])}>{weekdayLabel[day]}</button>)}</div>
              <div className="inline-form"><input type="time" value={patternStart} onChange={(event) => setPatternStart(event.target.value)} aria-label={t("Start time")} /><input type="time" value={patternEnd} onChange={(event) => setPatternEnd(event.target.value)} aria-label={t("End time")} /><input name="effectiveFrom" type="date" required aria-label={t("Effective from")} /><button className="button-primary" disabled={!days.length}><Plus size={13} />{t("Save pattern")}</button></div>
            </form>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Materials")}</div><p className="panel-subtitle">{t("Library documents and external links for this class.")}</p></div></div>
          <div className="record-panel">{data.documents.map((document) => <div className="record-line" key={document.id}><FileText size={14} /><div><strong>{document.title}</strong><span>{document.fileName}</span></div></div>)}{data.materials.map((material) => <div className="record-line" key={material.id}><FileText size={14} /><div><strong>{material.title}</strong>{material.url && <a href={material.url} target="_blank" rel="noreferrer">{material.url}</a>}</div></div>)}
            <form className="inline-form" onSubmit={(event) => void addMaterial(event)}><input name="title" placeholder={t("Material title")} required /><input name="url" type="url" placeholder={t("Link")} /><button className="button-secondary"><Plus size={13} />{t("Add")}</button></form>
          </div>
        </section>
      </div>
    </div>
  </main>;
}
