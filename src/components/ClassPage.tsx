"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, CalendarDays, Check, FileText, MessageSquare, Pencil, Plus, ReceiptText, Search, Trash2, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { DialogShell } from "@/components/ui/dialog";
import { RecurringTuitionDialog } from "@/components/RecurringTuitionDialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMediumDate, formatMoney, formatTime, zonedDateTimeToIso } from "@/lib/format";

type ClassDetail = {
  id: string; name: string; subject: string | null; level: string | null; description: string | null; status: string;
  startDate: string | null; endDate: string | null;
  tuitionType: string | null; tuitionAmount: number | null; tuitionPeriodType: string | null; tuitionCredits: number | null;
  gradeId: string | null; mainTeacherId: string | null; canManage: boolean; isManager: boolean;
  mainTeacher: { id: string; name: string; email: string } | null;
  grade: { id: string; name: string; tuitionType?: string | null; tuitionAmount?: number | null; tuitionPeriodType?: string | null; tuitionCredits?: number | null } | null;
  enrolments: { id: string; status: string; startDate: string; endDate: string | null; subject: string | null; learner: { id: string; name: string; level: string | null }; tuitionPlan: { type: string; amount: number; credits: number | null } | null }[];
  learners: { joinedAt: string; learner: { id: string; name: string; level: string | null } }[];
  schedulePatterns: { id: string; weekdays: string; startTime: string; endTime: string; effectiveFrom: string; effectiveTo: string | null; active: boolean; generatedThrough: string | null }[];
  sessions: { id: string; title: string; startsAt: string; endsAt: string; status: string; teacher: { name: string }; participants: { learner: { name: string } }[]; covers: { teacher: { name: string } }[] }[];
  materials: { id: string; title: string; url: string | null; createdAt: string }[];
  documents: { id: string; title: string; fileName: string }[];
  gradeDocuments: { id: string; title: string; fileName: string }[];
};

type Learner = { id: string; name: string; level: string | null };
type Grade = { id: string; name: string };
type Teacher = { id: string; name: string };

const weekdays = [1, 2, 3, 4, 5, 6, 7];
const weekdayLabel: Record<number, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };

export function ClassPage({ groupId }: { groupId: string }) {
  const { t, language } = useLanguage();
  const { timezone, currency } = useWorkspaceFormat();
  const date = (value: string) => formatMediumDate(value, language, timezone);
  const calendarDate = (value: string) => formatMediumDate(value, language, "UTC");
  const { confirm } = useConfirmDialog();
  const router = useRouter();
  const [data, setData] = useState<ClassDetail | null>(null);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [rosterSearch, setRosterSearch] = useState("");
  const [rosterStatusFilter, setRosterStatusFilter] = useState("ALL");
  const [rosterPlanFilter, setRosterPlanFilter] = useState("ALL");
  const [selectedLearnerIds, setSelectedLearnerIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingTuition, setEditingTuition] = useState(false);
  const [savingClass, setSavingClass] = useState(false);
  const [editName, setEditName] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [editLevel, setEditLevel] = useState("");
  const [editGradeId, setEditGradeId] = useState("");
  const [editMainTeacherId, setEditMainTeacherId] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState<number[]>([1, 3]);
  const [patternStart, setPatternStart] = useState("17:00");
  const [patternEnd, setPatternEnd] = useState("18:30");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/classes/${groupId}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load this class.");
      setData(result.data);
      const [learnersResponse, gradesResponse, teamResponse] = await Promise.all([
        fetch("/api/v1/students", { cache: "no-store" }),
        fetch("/api/v1/grades", { cache: "no-store" }),
        result.data?.isManager ? fetch("/api/v1/team", { cache: "no-store" }) : Promise.resolve(null),
      ]);
      if (learnersResponse.ok) setLearners((await learnersResponse.json()).data ?? []);
      if (gradesResponse.ok) setGrades((await gradesResponse.json()).data ?? []);
      if (teamResponse?.ok) {
        const teamRows = (await teamResponse.json()).data ?? [];
        setTeachers(teamRows.map((member: { user: Teacher }) => member.user));
      }
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load this class."); }
    finally { setLoading(false); }
  }, [groupId]);

  function openEdit() {
    if (!data) return;
    setEditName(data.name);
    setEditSubject(data.subject ?? "");
    setEditLevel(data.level ?? "");
    setEditGradeId(data.gradeId ?? data.grade?.id ?? "");
    setEditMainTeacherId(data.mainTeacherId ?? data.mainTeacher?.id ?? "");
    setEditStatus(data.status || "ACTIVE");
    setEditStartDate(data.startDate ? data.startDate.slice(0, 10) : "");
    setEditEndDate(data.endDate ? data.endDate.slice(0, 10) : "");
    setEditDescription(data.description ?? "");
    setEditing(true);
  }

  async function saveClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    setSavingClass(true);
    setError("");
    setNotice("");
    try {
      const payload: Record<string, unknown> = {
        name: editName,
        subject: editSubject,
        level: editLevel || null,
        gradeId: editGradeId || null,
        status: editStatus,
        startDate: editStartDate || null,
        endDate: editEndDate || null,
        description: editDescription || null,
      };
      if (data.isManager) payload.mainTeacherId = editMainTeacherId || null;
      const response = await fetch(`/api/v1/classes/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update this class.");
      setEditing(false);
      setNotice(t("Class updated."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this class.");
    } finally {
      setSavingClass(false);
    }
  }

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
        learnerId: form.get("learnerId"), groupId, startDate: form.get("startDate") ? zonedDateTimeToIso(String(form.get("startDate")), "00:00", timezone) : undefined,
        tuitionType: type || undefined, amount: amount ? Number(amount) : undefined, credits: credits ? Number(credits) : undefined,
      }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not enrol this student."); else { (event.target as HTMLFormElement).reset(); setEnrolOpen(false); setNotice(t("Student enrolled.")); await load(); }
  }

  async function removeEnrolment(id: string, name: string) {
    if (!(await confirm({ description: t("End {name}'s enrolment in this class?", { name }), confirmLabel: t("End enrolment") }))) return;
    const response = await fetch(`/api/v1/enrolments/${id}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not end this enrolment."); else { setNotice(t("Enrolment ended.")); await load(); }
  }

  async function removeGroupStudent(learnerId: string, name: string) {
    if (!(await confirm({ description: t("Remove {name} from this class?", { name }), confirmLabel: t("Remove") }))) return;
    const response = await fetch(`/api/v1/classes/${groupId}/students?learnerId=${encodeURIComponent(learnerId)}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not remove student."); else { setNotice(t("Student removed.")); await load(); }
  }

  async function bulkRemoveRoster(entries: (ClassDetail["enrolments"][number] & { groupOnly?: boolean })[]) {
    const targets = entries.filter((entry) => selectedLearnerIds.includes(entry.learner.id) && entry.status === "ACTIVE");
    if (!targets.length) return;
    if (!(await confirm({
      title: t("Remove {count} selected?", { count: targets.length }),
      description: t("Remove the selected students from this class roster?"),
      confirmLabel: t("Remove"),
    }))) return;
    setBulkBusy(true);
    setError("");
    try {
      const results = await Promise.all(targets.map(async (entry) => {
        const res = "groupOnly" in entry && entry.groupOnly
          ? await fetch(`/api/v1/classes/${groupId}/students?learnerId=${encodeURIComponent(entry.learner.id)}`, { method: "DELETE" })
          : await fetch(`/api/v1/enrolments/${entry.id}`, { method: "DELETE" });
        if (res.ok) return { id: entry.learner.id, ok: true as const };
        const json = await res.json().catch(() => ({}));
        return { id: entry.learner.id, ok: false as const, error: String(json.error ?? "") };
      }));
      const failed = results.filter((res) => !res.ok);
      if (failed.length) {
        setError(failed[0]?.error || t("{count} student(s) could not be removed.", { count: failed.length }));
        setSelectedLearnerIds(failed.map((item) => item.id));
      } else {
        setSelectedLearnerIds([]);
      }
      await load();
      if (failed.length < results.length) setNotice(t("Roster updated."));
    } finally {
      setBulkBusy(false);
    }
  }

  async function addPattern(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/schedule-patterns", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId, weekdays: days, startTime: patternStart, endTime: patternEnd,
        effectiveFrom: zonedDateTimeToIso(String(form.get("effectiveFrom")), "00:00", timezone),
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
      body: JSON.stringify({ date: zonedDateTimeToIso(String(form.get("date")), "00:00", timezone), reason: form.get("reason") || null }),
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
  if (!data) return <main className="page-content"><div className="auth-error">{t(error || "Class not found.")}</div><Link href="/classes" className="text-link">{t("Back to classes")}</Link></main>;

  const effectiveTuition = data?.tuitionAmount
    ? { type: data.tuitionType, amount: data.tuitionAmount, periodType: data.tuitionPeriodType }
    : data?.grade?.tuitionAmount
      ? { type: data.grade.tuitionType, amount: data.grade.tuitionAmount, periodType: data.grade.tuitionPeriodType }
      : null;

  const roster = [
    ...data.enrolments,
    ...(data.learners ?? [])
      .filter(({ learner }) => !data.enrolments.some((entry) => entry.learner.id === learner.id))
      .map(({ learner, joinedAt }) => ({
        id: `group-${learner.id}`,
        status: "ACTIVE",
        startDate: joinedAt,
        endDate: null,
        subject: null,
        learner,
        tuitionPlan: null,
        groupOnly: true,
      })),
  ];
  const activeCount = roster.filter((entry) => entry.status === "ACTIVE").length;
  const filteredRoster = roster.filter((entry) => {
    if (rosterStatusFilter !== "ALL" && entry.status !== rosterStatusFilter) return false;
    if (rosterPlanFilter === "NONE" && entry.tuitionPlan) return false;
    if (rosterPlanFilter === "PACKAGE" && entry.tuitionPlan?.type !== "PACKAGE") return false;
    if (rosterPlanFilter === "FIXED_PERIOD" && entry.tuitionPlan?.type !== "FIXED_PERIOD") return false;
    if (rosterSearch && !entry.learner.name.toLowerCase().includes(rosterSearch.toLowerCase())) return false;
    return true;
  });
  const hasRosterFilters = Boolean(rosterSearch || rosterStatusFilter !== "ALL" || rosterPlanFilter !== "ALL");
  const visibleSelectedIds = selectedLearnerIds.filter((id) => roster.some((entry) => entry.learner.id === id));

  return <main className="page-content">
    <div className="page-heading">
      <div>{(data.subject || data.level || data.grade) && <div className="eyebrow">{[data.subject, data.level].filter(Boolean).join(" · ")}{data.grade ? <>{(data.subject || data.level) ? " · " : ""}<Link href={`/grades/${data.grade.id}`} className="text-link">{data.grade.name}</Link></> : null}</div>}<h1>{data.name}</h1><p>{data.mainTeacher ? t("Main teacher: {name}", { name: data.mainTeacher.name }) : t("No main teacher assigned")} · {t(activeCount === 1 ? "{count} active student" : "{count} active students", { count: activeCount })}{(data.startDate || data.endDate) ? ` · ${t("Period")}: ${data.startDate ? calendarDate(data.startDate) : "—"} – ${data.endDate ? calendarDate(data.endDate) : "—"}` : ""}{effectiveTuition ? ` · ${t(effectiveTuition.type === "PACKAGE" ? "Prepaid package" : effectiveTuition.periodType === "TERM" ? "Per term" : "Monthly")}: ${formatMoney(effectiveTuition.amount, currency, language)}` : ""}</p></div>
      <div className="lesson-actions">{data.isManager && <Button type="button" variant="outline" onClick={() => setEditingTuition(true)}><ReceiptText size={14} />{t("Tuition")}</Button>}{data.canManage && <><Button type="button" variant="outline" onClick={openEdit}><Pencil size={14} />{t("Edit")}</Button><Button asChild variant="secondary"><Link href={`/transfers?class=${groupId}`}><ArrowRightLeft size={14} />{t("Transfer")}</Link></Button></>}</div>
    </div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    <div className="dashboard-grid" style={{ gridTemplateColumns: "minmax(0,1.2fr) minmax(300px,.8fr)", alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
        <section className="panel">
          <div className="panel-header"><div><h2 className="panel-title">{t("Roster")}</h2></div><div className="panel-header-actions"><Badge>{activeCount}</Badge>{data.canManage && <Button type="button" variant="outline" size="sm" aria-expanded={enrolOpen} aria-controls="roster-enrol-form" onClick={() => setEnrolOpen((open) => !open)}><Plus size={13} />{t("Enrol student")}</Button>}</div></div>
          {roster.length > 0 && (
            <div className="section-toolbar" style={{ padding: "0 16px 12px" }}>
              <label className="search-field"><Search size={14} /><Input aria-label={t("Search roster")} placeholder={t("Search students…")} value={rosterSearch} onChange={(event) => setRosterSearch(event.target.value)} /></label>
              <Select aria-label={t("Filter roster by status")} value={rosterStatusFilter} onChange={(event) => setRosterStatusFilter(event.target.value)} className="w-[150px] max-sm:w-full">
                <option value="ALL">{t("All statuses")}</option>
                <option value="ACTIVE">{t("Active")}</option>
                <option value="ARCHIVED">{t("Archived")}</option>
              </Select>
              <Select aria-label={t("Filter roster by plan")} value={rosterPlanFilter} onChange={(event) => setRosterPlanFilter(event.target.value)} className="w-[155px] max-sm:w-full">
                <option value="ALL">{t("All plans")}</option>
                <option value="PACKAGE">{t("Prepaid package")}</option>
                <option value="FIXED_PERIOD">{t("Fixed period")}</option>
                <option value="NONE">{t("No plan")}</option>
              </Select>
              {hasRosterFilters && (
                <div className="filter-chips">
                  {rosterSearch && <span className="filter-chip">{t("Search: {query}", { query: rosterSearch })}<Button variant="ghost" size="sm" onClick={() => setRosterSearch("")} aria-label={t("Clear search")}>×</Button></span>}
                  {rosterStatusFilter !== "ALL" && <span className="filter-chip">{t("Status: {status}", { status: t(rosterStatusFilter.toLowerCase()) })}<Button variant="ghost" size="sm" onClick={() => setRosterStatusFilter("ALL")} aria-label={t("Clear status filter")}>×</Button></span>}
                  {rosterPlanFilter !== "ALL" && <span className="filter-chip">{t("Plan")}: {t(rosterPlanFilter === "PACKAGE" ? "Prepaid package" : rosterPlanFilter === "FIXED_PERIOD" ? "Fixed period" : "No plan")}<Button variant="ghost" size="sm" onClick={() => setRosterPlanFilter("ALL")} aria-label={t("Clear plan filter")}>×</Button></span>}
                  <Button variant="ghost" size="sm" onClick={() => { setRosterSearch(""); setRosterStatusFilter("ALL"); setRosterPlanFilter("ALL"); }}>{t("Clear filters")}</Button>
                </div>
              )}
            </div>
          )}
          {data.canManage && visibleSelectedIds.length > 0 && (
            <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm" role="region" aria-label={t("Roster bulk actions")}>
              <div className="flex items-center gap-2">
                <strong>{t("{count} selected", { count: visibleSelectedIds.length })}</strong>
                <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelectedLearnerIds([])}>{t("Clear")}</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" disabled={bulkBusy} onClick={() => router.push(`/messages?learners=${visibleSelectedIds.join(",")}`)}>
                  <MessageSquare size={13} />{t("Message")}
                </Button>
                <Button type="button" variant="destructive" size="sm" disabled={bulkBusy} onClick={() => void bulkRemoveRoster(roster)}>
                  <Trash2 size={13} />{t("Remove")}
                </Button>
              </div>
            </div>
          )}
          <div className="table-wrap"><Table className="data-table compact-table"><thead><tr><th className="w-10">{data.canManage && <Checkbox aria-label={t("Select all students")} checked={filteredRoster.length > 0 && filteredRoster.every((entry) => selectedLearnerIds.includes(entry.learner.id))} onCheckedChange={(checked) => setSelectedLearnerIds(checked ? filteredRoster.map((entry) => entry.learner.id) : [])} />}</th><th>{t("Student")}</th><th className="hidden md:table-cell">{t("Started")}</th><th className="hidden md:table-cell">{t("Tuition")}</th><th>{t("Status")}</th><th aria-label={t("Actions")} /></tr></thead><tbody>{filteredRoster.map((enrolment) => <tr key={enrolment.id}><td>{data.canManage && <Checkbox aria-label={t("Select student")} checked={selectedLearnerIds.includes(enrolment.learner.id)} onCheckedChange={(checked) => setSelectedLearnerIds((current) => checked ? [...current, enrolment.learner.id] : current.filter((id) => id !== enrolment.learner.id))} />}</td><td><Link href={`/students/${enrolment.learner.id}`} className="person-name text-link">{enrolment.learner.name}</Link></td><td className="hidden md:table-cell">{date(enrolment.startDate)}</td><td className="hidden md:table-cell">{enrolment.tuitionPlan ? `${t(enrolment.tuitionPlan.type === "PACKAGE" ? "Package" : "Fixed period")} · ${enrolment.tuitionPlan.credits ?? ""}` : t("Not set")}</td><td><Badge variant={enrolment.status === "ACTIVE" ? "default" : "secondary"}>{t(enrolment.status.toLowerCase())}</Badge></td><td>{data.canManage && enrolment.status === "ACTIVE" && ("groupOnly" in enrolment ? <Button variant="ghost" size="sm" onClick={() => void removeGroupStudent(enrolment.learner.id, enrolment.learner.name)} aria-label={t("Remove student")}><Trash2 size={13} /></Button> : <Button variant="ghost" size="sm" onClick={() => void removeEnrolment(enrolment.id, enrolment.learner.name)} aria-label={t("End enrolment")}><Trash2 size={13} /></Button>)}</td></tr>)}{!filteredRoster.length && <tr><td colSpan={6}><p className="empty-copy" style={{ margin: 0, padding: "16px 0" }}>{hasRosterFilters ? t("No matching students") : t("No students yet")}</p></td></tr>}</tbody></Table></div>
          {data.canManage && enrolOpen && <form id="roster-enrol-form" className="inline-form roster-form" onSubmit={(event) => void enrol(event)}>
            <div className="field"><Label htmlFor="learnerId">{t("Student")}</Label><Select id="learnerId" name="learnerId" required><option value="">{t("Select student")}</option>{learners.filter((learner) => !roster.some((entry) => entry.learner.id === learner.id && entry.status === "ACTIVE")).map((learner) => <option key={learner.id} value={learner.id}>{learner.name}</option>)}</Select></div>
            <div className="field"><Label htmlFor="startDate">{t("Start")}</Label><Input id="startDate" name="startDate" type="date" /></div>
            <div className="field"><Label htmlFor="tuitionType">{t("Plan")}</Label><Select id="tuitionType" name="tuitionType"><option value="">{t("No plan")}</option><option value="FIXED_PERIOD">{t("Fixed period")}</option><option value="PACKAGE">{t("Prepaid package")}</option></Select></div>
            <div className="field"><Label htmlFor="amount">{t("Amount")}</Label><Input id="amount" name="amount" type="number" min="0" /></div>
            <div className="field"><Label htmlFor="credits">{t("Credits")}</Label><Input id="credits" name="credits" type="number" min="0" /></div>
            <Button type="submit"><Plus size={13} />{t("Enrol")}</Button>
          </form>}
        </section>

        <section className="panel">
          <div className="panel-header"><div><h2 className="panel-title">{t("Upcoming lessons")}</h2></div></div>
          <div className="agenda-list">{data.sessions.map((session) => <Link href={`/sessions/${session.id}`} key={session.id} className="agenda-row"><div className="agenda-time"><strong>{formatTime(session.startsAt, language, timezone)}</strong><span>{date(session.startsAt)}</span></div><div className={`agenda-stripe ${session.status === "CANCELLED" ? "cancelled" : "class"}`} /><div className="agenda-copy"><div className="agenda-title">{session.title}</div><div className="agenda-meta">{session.teacher.name}{session.covers.length ? ` · ${t("Cover: {name}", { name: session.covers[0].teacher.name })}` : ""}</div><div className="agenda-students">{session.participants.map((participant) => participant.learner.name).join(", ") || t("No students")}</div></div><Badge variant={session.status === "CANCELLED" ? "destructive" : "secondary"}>{t(session.status.toLowerCase())}</Badge></Link>)}{!data.sessions.length && <div className="empty-state"><div className="empty-title">{t("No lessons yet")}</div></div>}</div>
        </section>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
        <section className="panel">
          <div className="panel-header"><div><h2 className="panel-title">{t("Weekly schedule")}</h2></div><CalendarDays size={17} color="var(--green)" /></div>
          <div className="record-panel">{data.schedulePatterns.map((pattern) => <div className="schedule-pattern" key={pattern.id}><div><strong>{pattern.weekdays.split(",").map((day) => weekdayLabel[Number(day)]).join(" · ")} · {pattern.startTime}–{pattern.endTime}</strong><span>{t("From {date}", { date: date(pattern.effectiveFrom) })}{pattern.generatedThrough ? ` · ${t("Generated through {date}", { date: date(pattern.generatedThrough) })}` : ""}</span></div>{data.canManage && <div className="lesson-actions"><Button variant="ghost" size="sm" onClick={() => void generate(pattern.id)}>{t("Generate")}</Button></div>}{data.canManage && <form className="inline-form skip-form" onSubmit={(event) => void skipDate(event, pattern.id)}><div className="field"><Label htmlFor={`skip-date-${pattern.id}`}>{t("Date to skip")}</Label><Input id={`skip-date-${pattern.id}`} name="date" type="date" required /></div><div className="field"><Label htmlFor={`skip-reason-${pattern.id}`}>{t("Reason")}</Label><Input id={`skip-reason-${pattern.id}`} name="reason" placeholder={t("Reason")} /></div><Button type="submit" variant="ghost" size="sm">{t("Skip date")}</Button></form>}</div>)}{!data.schedulePatterns.length && <p className="empty-copy">{t("No schedule yet")}</p>}
            {data.canManage && <form className="schedule-form" onSubmit={(event) => void addPattern(event)}>
              <div className="day-picker">{weekdays.map((day) => <Button key={day} type="button" variant={days.includes(day) ? "default" : "ghost"} size="sm" aria-pressed={days.includes(day)} onClick={() => setDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day])}>{weekdayLabel[day]}</Button>)}</div>
              <div className="inline-form"><div className="field"><Label htmlFor="pattern-start">{t("Start time")}</Label><Input id="pattern-start" type="time" value={patternStart} onChange={(event) => setPatternStart(event.target.value)} /></div><div className="field"><Label htmlFor="pattern-end">{t("End time")}</Label><Input id="pattern-end" type="time" value={patternEnd} onChange={(event) => setPatternEnd(event.target.value)} /></div><div className="field"><Label htmlFor="pattern-effective-from">{t("Effective from")}</Label><Input id="pattern-effective-from" name="effectiveFrom" type="date" required /></div><Button type="submit" disabled={!days.length}><Plus size={13} />{t("Save pattern")}</Button></div>
            </form>}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header"><div><h2 className="panel-title">{t("Materials")}</h2></div></div>
          <div className="record-panel">
            {data.documents.map((document) => <div className="record-line" key={document.id}><FileText size={14} /><div style={{ flex: 1 }}><strong>{document.title}</strong><span>{document.fileName}</span></div><a href={`/api/v1/library/${document.id}`} className="text-link">{t("Download")}</a></div>)}
            {data.materials.map((material) => <div className="record-line" key={material.id}><FileText size={14} /><div><strong>{material.title}</strong>{material.url && <a href={material.url} target="_blank" rel="noreferrer">{material.url}</a>}</div></div>)}
            {!data.documents.length && !data.materials.length && <p className="empty-copy">{t("No materials yet")}</p>}
            {data.grade && (
              <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)" }}>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <strong className="text-xs uppercase tracking-wide text-muted-foreground">{t("Grade materials")}</strong>
                  <Link href={`/grades/${data.grade.id}`} className="text-link inline-flex min-h-9 items-center text-xs">{data.grade.name}</Link>
                </div>
                {data.gradeDocuments.map((document) => (
                  <div className="record-line" key={document.id} style={{ paddingLeft: 0, paddingRight: 0 }}>
                    <FileText size={14} />
                    <div style={{ flex: 1 }}>
                      <strong>{document.title}</strong>
                      <span>{document.fileName}</span>
                    </div>
                    <a href={`/api/v1/library/${document.id}`} className="text-link">{t("Download")}</a>
                  </div>
                ))}
                {!data.gradeDocuments.length && <p className="field-hint">{t("No grade materials yet.")} <Link href="/library" className="text-link">{t("Add in library")}</Link></p>}
              </div>
            )}
            {data.canManage && <form className="inline-form" onSubmit={(event) => void addMaterial(event)}><div className="field"><Label htmlFor="material-title">{t("Material title")}</Label><Input id="material-title" name="title" required /></div><div className="field"><Label htmlFor="material-url">{t("Link")}</Label><Input id="material-url" name="url" type="url" /></div><Button type="submit"><Plus size={13} />{t("Add")}</Button></form>}
          </div>
        </section>
      </div>
    </div>

    {editing && data.canManage && <DialogShell labelledBy="edit-class-heading" onClose={() => setEditing(false)}>
      <header className="modal-head"><div><h2 id="edit-class-heading">{t("Edit class")}</h2></div><Button variant="ghost" size="sm" onClick={() => setEditing(false)} aria-label={t("Close")}><X size={17} /></Button></header>
      <form className="modal-body" onSubmit={(event) => void saveClass(event)}>
        <div className="form-grid">
          <div className="field"><Label htmlFor="edit-class-name">{t("Class label")} *</Label><Input id="edit-class-name" value={editName} onChange={(event) => setEditName(event.target.value)} required minLength={2} maxLength={120} /></div>
          <div className="field"><Label htmlFor="edit-class-subject">{t("Subject")} *</Label><Input id="edit-class-subject" value={editSubject} onChange={(event) => setEditSubject(event.target.value)} required maxLength={100} /></div>
          <div className="field"><Label htmlFor="edit-class-level">{t("Level (optional)")}</Label><Input id="edit-class-level" value={editLevel} onChange={(event) => setEditLevel(event.target.value)} maxLength={80} /></div>
          <div className="field"><Label htmlFor="edit-class-status">{t("Status")}</Label><Select id="edit-class-status" value={editStatus} onChange={(event) => setEditStatus(event.target.value)}><option value="ACTIVE">{t("Active")}</option><option value="ARCHIVED">{t("Archived")}</option></Select></div>
          <div className="field"><Label htmlFor="edit-class-start-date">{t("Start date")}</Label><Input id="edit-class-start-date" type="date" value={editStartDate} onChange={(event) => setEditStartDate(event.target.value)} /></div>
          <div className="field"><Label htmlFor="edit-class-end-date">{t("End date")}</Label><Input id="edit-class-end-date" type="date" value={editEndDate} onChange={(event) => setEditEndDate(event.target.value)} /></div>
          <div className="field"><Label htmlFor="edit-class-grade">{t("School grade (optional)")}</Label><Select id="edit-class-grade" value={editGradeId} onChange={(event) => setEditGradeId(event.target.value)}><option value="">{t("No grade")}</option>{grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}</Select></div>
          {data.isManager && <div className="field"><Label htmlFor="edit-class-teacher">{t("Main teacher")}</Label><Select id="edit-class-teacher" value={editMainTeacherId} onChange={(event) => setEditMainTeacherId(event.target.value)}><option value="">{t("No main teacher assigned")}</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</Select></div>}
          <div className="field full"><Label htmlFor="edit-class-description">{t("Description")}</Label><Textarea id="edit-class-description" value={editDescription} onChange={(event) => setEditDescription(event.target.value)} /></div>
        </div>
        <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>{t("Cancel")}</Button><Button type="submit" loading={savingClass}>{savingClass ? t("Saving…") : t("Save changes")}</Button></div>
      </form>
    </DialogShell>}
    {editingTuition && data.isManager && (
      <RecurringTuitionDialog
        targetType="CLASS"
        targets={[data]}
        initialTargetId={data.id}
        onClose={() => setEditingTuition(false)}
        onSaved={(message) => {
          setEditingTuition(false);
          setNotice(message);
          void load();
        }}
      />
    )}
  </main>;
}
