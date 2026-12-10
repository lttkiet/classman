"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, CalendarDays, Check, FileText, Plus, Trash2, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { Button } from "@/components/ui/button";
import { Table } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";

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
  const { confirm } = useConfirmDialog();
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
    if (!(await confirm({ description: t("End {name}'s enrolment in this class?", { name }), confirmLabel: t("End enrolment") }))) return;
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
      <div><Link href="/groups" className="text-link">← {t("Classes")}</Link><div className="eyebrow">{data.subject ?? t("Class")} {data.level ? `· ${data.level}` : ""}</div><h1>{data.name}</h1><p>{data.mainTeacher ? t("Main teacher: {name}", { name: data.mainTeacher.name }) : t("No main teacher assigned")} · {t(data.enrolments.filter((item) => item.status === "ACTIVE").length === 1 ? "{count} active student" : "{count} active students", { count: data.enrolments.filter((item) => item.status === "ACTIVE").length })}</p></div>
      <div className="lesson-actions"><Button asChild variant="secondary" className="button-secondary"><Link href={`/transfers?class=${groupId}`}><ArrowRightLeft size={14} />{t("Transfer class")}</Link></Button></div>
    </div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    <div className="dashboard-grid" style={{ gridTemplateColumns: "minmax(0,1.2fr) minmax(300px,.8fr)", alignItems: "start" }}>
      <div style={{ display: "grid", gap: 18 }}>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Roster")}</div><p className="panel-subtitle">{t("The roster comes from active enrolments. Ending an enrolment keeps its history.")}</p></div><Badge>{data.enrolments.filter((item) => item.status === "ACTIVE").length}</Badge></div>
          <div className="table-wrap"><Table className="data-table"><thead><tr><th>{t("Student")}</th><th>{t("Started")}</th><th>{t("Tuition")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{data.enrolments.map((enrolment) => <tr key={enrolment.id}><td><Link href={`/learners/${enrolment.learner.id}`} className="person-name">{enrolment.learner.name}</Link></td><td>{date(enrolment.startDate)}</td><td>{enrolment.tuitionPlan ? `${t(enrolment.tuitionPlan.type === "PACKAGE" ? "Package" : "Fixed period")} · ${enrolment.tuitionPlan.credits ?? ""}` : t("Not set")}</td><td><Badge variant={enrolment.status === "ACTIVE" ? "default" : "secondary"}>{t(enrolment.status.toLowerCase())}</Badge></td><td>{enrolment.status === "ACTIVE" && <Button variant="ghost" size="sm" onClick={() => void removeEnrolment(enrolment.id, enrolment.learner.name)} aria-label={t("End enrolment")}><Trash2 size={13} /></Button>}</td></tr>)}{!data.enrolments.length && <tr><td colSpan={5}><p className="empty-copy" style={{ margin: 0, padding: "16px 0" }}>{t("No students enrolled yet. Add one below.")}</p></td></tr>}</tbody></Table></div>
          <form className="inline-form roster-form" onSubmit={(event) => void enrol(event)}>
            <div className="field"><Label htmlFor="learnerId">{t("Add a student…")}</Label><Select id="learnerId" name="learnerId" required><option value="">{t("Add a student…")}</option>{learners.filter((learner) => !data.enrolments.some((enrolment) => enrolment.learner.id === learner.id && enrolment.status === "ACTIVE")).map((learner) => <option key={learner.id} value={learner.id}>{learner.name}</option>)}</Select></div>
            <div className="field"><Label htmlFor="startDate">{t("Start date")}</Label><Input id="startDate" name="startDate" type="date" /></div>
            <div className="field"><Label htmlFor="tuitionType">{t("Tuition plan")}</Label><Select id="tuitionType" name="tuitionType"><option value="">{t("No tuition plan yet")}</option><option value="FIXED_PERIOD">{t("Fixed period")}</option><option value="PACKAGE">{t("Prepaid package")}</option></Select></div>
            <div className="field"><Label htmlFor="amount">{t("Amount")}</Label><Input id="amount" name="amount" type="number" min="0" placeholder={t("Amount")} /></div>
            <div className="field"><Label htmlFor="credits">{t("Credits")}</Label><Input id="credits" name="credits" type="number" min="0" placeholder={t("Credits")} /></div>
            <Button type="submit"><Plus size={13} />{t("Enrol")}</Button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Upcoming lessons")}</div><p className="panel-subtitle">{t("Lessons generated from the weekly pattern, plus one-off sessions.")}</p></div></div>
          <div className="agenda-list">{data.sessions.map((session) => <Link href={`/sessions/${session.id}`} key={session.id} className="agenda-row"><div className="agenda-time"><strong>{new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(session.startsAt))}</strong><span>{date(session.startsAt)}</span></div><div className={`agenda-stripe ${session.status === "CANCELLED" ? "cancelled" : "class"}`} /><div className="agenda-copy"><div className="agenda-title">{session.title}</div><div className="agenda-meta">{session.teacher.name}{session.covers.length ? ` · ${t("Cover: {name}", { name: session.covers[0].teacher.name })}` : ""}</div><div className="agenda-students">{session.participants.map((participant) => participant.learner.name).join(", ") || t("No students")}</div></div><Badge variant={session.status === "CANCELLED" ? "destructive" : "secondary"}>{t(session.status.toLowerCase())}</Badge></Link>)}{!data.sessions.length && <div className="empty-state"><div className="empty-title">{t("No lessons scheduled yet")}</div><div className="empty-copy">{t("Set a weekly pattern to generate the next eight weeks.")}</div></div>}</div>
        </section>
      </div>

      <div style={{ display: "grid", gap: 18 }}>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Weekly schedule")}</div><p className="panel-subtitle">{t("Recurring lessons generate for a rolling eight-week horizon.")}</p></div><CalendarDays size={17} color="var(--green)" /></div>
          <div className="record-panel">{data.schedulePatterns.map((pattern) => <div className="schedule-pattern" key={pattern.id}><div><strong>{pattern.weekdays.split(",").map((day) => weekdayLabel[Number(day)]).join(" · ")} · {pattern.startTime}–{pattern.endTime}</strong><span>{t("From {date}", { date: date(pattern.effectiveFrom) })}{pattern.generatedThrough ? ` · ${t("Generated through {date}", { date: date(pattern.generatedThrough) })}` : ""}</span></div><div className="lesson-actions"><Button variant="ghost" size="sm" onClick={() => void generate(pattern.id)}>{t("Generate")}</Button></div><form className="inline-form skip-form" onSubmit={(event) => void skipDate(event, pattern.id)}><div className="field"><Label htmlFor={`skip-date-${pattern.id}`}>{t("Date to skip")}</Label><Input id={`skip-date-${pattern.id}`} name="date" type="date" required /></div><div className="field"><Label htmlFor={`skip-reason-${pattern.id}`}>{t("Reason")}</Label><Input id={`skip-reason-${pattern.id}`} name="reason" placeholder={t("Reason")} /></div><Button type="submit" variant="ghost" size="sm">{t("Skip date")}</Button></form></div>)}{!data.schedulePatterns.length && <p className="empty-copy">{t("No recurring schedule yet.")}</p>}
            <form className="schedule-form" onSubmit={(event) => void addPattern(event)}>
              <div className="day-picker">{weekdays.map((day) => <Button key={day} type="button" variant={days.includes(day) ? "default" : "ghost"} size="sm" aria-pressed={days.includes(day)} onClick={() => setDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day])}>{weekdayLabel[day]}</Button>)}</div>
              <div className="inline-form"><div className="field"><Label htmlFor="pattern-start">{t("Start time")}</Label><Input id="pattern-start" type="time" value={patternStart} onChange={(event) => setPatternStart(event.target.value)} /></div><div className="field"><Label htmlFor="pattern-end">{t("End time")}</Label><Input id="pattern-end" type="time" value={patternEnd} onChange={(event) => setPatternEnd(event.target.value)} /></div><div className="field"><Label htmlFor="pattern-effective-from">{t("Effective from")}</Label><Input id="pattern-effective-from" name="effectiveFrom" type="date" required /></div><Button type="submit" disabled={!days.length}><Plus size={13} />{t("Save pattern")}</Button></div>
            </form>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Materials")}</div><p className="panel-subtitle">{t("Library documents and external links for this class.")}</p></div></div>
          <div className="record-panel">{data.documents.map((document) => <div className="record-line" key={document.id}><FileText size={14} /><div><strong>{document.title}</strong><span>{document.fileName}</span></div></div>)}{data.materials.map((material) => <div className="record-line" key={material.id}><FileText size={14} /><div><strong>{material.title}</strong>{material.url && <a href={material.url} target="_blank" rel="noreferrer">{material.url}</a>}</div></div>)}{!data.documents.length && !data.materials.length && <p className="empty-copy">{t("No materials attached to this class yet.")}</p>}
            <form className="inline-form" onSubmit={(event) => void addMaterial(event)}><div className="field"><Label htmlFor="material-title">{t("Material title")}</Label><Input id="material-title" name="title" placeholder={t("Material title")} required /></div><div className="field"><Label htmlFor="material-url">{t("Link")}</Label><Input id="material-url" name="url" type="url" placeholder={t("Link")} /></div><Button type="submit"><Plus size={13} />{t("Add")}</Button></form>
          </div>
        </section>
      </div>
    </div>
  </main>;
}
