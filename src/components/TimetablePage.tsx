"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus, Search, X } from "lucide-react";
import { DialogShell } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { formatDayKey, formatShortDate, formatTime, zonedDateTimeToIso } from "@/lib/format";

type Session = {
  id: string; title: string; startsAt: string; endsAt: string; status: string; location: string | null;
  group?: { id: string; name: string; subject: string | null } | null;
  teacher: { id: string; name: string };
  participants: { attendance?: string; learner: { id: string; name: string } }[];
};
type Student = { id: string; name: string; className: string; level: string | null; isOwn: boolean };
type Group = { id: string; name: string; subject: string | null; isOwn: boolean; students: Student[] };
type Picker = { groups: Group[]; oneToOne: Student[] };
type Teacher = { id: string; name: string; role: string };

const SOON_WINDOW_MS = 2 * 3600000;

function sessionAppearance(session: Session, nowMs: number) {
  const startMs = new Date(session.startsAt).getTime();
  const endMs = new Date(session.endsAt).getTime();

  if (session.status === "CANCELLED") {
    return {
      cardClass: "border-destructive/40 bg-destructive/5 hover:bg-destructive/10",
      stripeClass: "bg-destructive",
      badgeVariant: "destructive" as const,
      label: "Cancelled",
    };
  }
  if (session.status === "COMPLETED") {
    return {
      cardClass: "border-border bg-muted/40 opacity-85 hover:bg-muted/70",
      stripeClass: "bg-muted-foreground/40",
      badgeVariant: "secondary" as const,
      label: "Completed",
    };
  }
  if (startMs <= nowMs && endMs >= nowMs) {
    return {
      cardClass: "border-amber-500/60 bg-amber-500/10 hover:bg-amber-500/15",
      stripeClass: "bg-amber-500",
      badgeVariant: "warning" as const,
      label: "In progress",
    };
  }
  if (startMs > nowMs && startMs - nowMs <= SOON_WINDOW_MS) {
    return {
      cardClass: "border-sky-500/60 bg-sky-500/10 hover:bg-sky-500/15",
      stripeClass: "bg-sky-500",
      badgeVariant: "info" as const,
      label: "Starting soon",
    };
  }
  if (endMs < nowMs) {
    return {
      cardClass: "border-border bg-muted/40 opacity-85 hover:bg-muted/70",
      stripeClass: "bg-muted-foreground/40",
      badgeVariant: "secondary" as const,
      label: "Ended",
    };
  }
  return {
    cardClass: "border-border bg-background hover:bg-muted/40",
    stripeClass: "bg-muted-foreground/30",
    badgeVariant: "outline" as const,
    label: "Scheduled",
  };
}

export function TimetablePage({ role, userId }: { role: string; userId: string }) {
  const { t, language } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const dayKey = useCallback((date: Date | string) => formatDayKey(date, timezone), [timezone]);
  const timeLabel = useCallback((date: Date | string) => formatTime(date, language, timezone), [language, timezone]);
  const dateLabel = useCallback((date: Date | string) => formatShortDate(date, language, timezone), [language, timezone]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [picker, setPicker] = useState<Picker>({ groups: [], oneToOne: [] });
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"day" | "week">("day");
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [teacherFilter, setTeacherFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");
  const [attendanceFilter, setAttendanceFilter] = useState("all");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [creating, setCreating] = useState(false);
  const manager = role === "OWNER" || role === "MANAGER";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sessionResponse, pickerResponse, teamResponse] = await Promise.all([
        fetch("/api/v1/sessions", { cache: "no-store" }),
        fetch("/api/v1/students/picker", { cache: "no-store" }),
        manager ? fetch("/api/v1/team", { cache: "no-store" }) : Promise.resolve(null),
      ]);
      const [sessionResult, pickerResult, teamResult] = await Promise.all([
        sessionResponse.json(),
        pickerResponse.json(),
        teamResponse ? teamResponse.json() : Promise.resolve({ data: [] }),
      ]);
      if (!sessionResponse.ok) throw new Error(sessionResult.error ?? "Could not load the timetable.");
      if (!pickerResponse.ok) throw new Error(pickerResult.error ?? "Could not load students.");
      const loadedSessions: Session[] = sessionResult.data ?? [];
      setNowMs(Date.now());
      setSessions(loadedSessions);
      setPicker(pickerResult.data ?? { groups: [], oneToOne: [] });
      if (teamResponse?.ok) {
        setTeachers((teamResult.data ?? []).map((member: { user: Teacher; role: string }) => ({ ...member.user, role: member.role })));
      } else {
        const seen = new Map<string, Teacher>();
        for (const s of loadedSessions) seen.set(s.teacher.id, { ...s.teacher, role: "TEACHER" });
        setTeachers([...seen.values()].sort((a, b) => a.name.localeCompare(b.name)));
      }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the timetable.");
    } finally { setLoading(false); }
  }, [manager]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const baseDate = useMemo(() => {
    return new Date(nowMs + offset * 86400000);
  }, [nowMs, offset]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => dayKey(new Date(baseDate.getTime() + index * 86400000))),
    [baseDate, dayKey],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sessions.filter((session) => {
      if (statusFilter === "active" && session.status === "CANCELLED") return false;
      if (statusFilter !== "active" && statusFilter !== "all") {
        const appearance = sessionAppearance(session, nowMs).label;
        const targetLabel = statusFilter === "IN_PROGRESS" ? "In progress"
          : statusFilter === "STARTING_SOON" ? "Starting soon"
          : statusFilter === "SCHEDULED" ? "Scheduled"
          : statusFilter === "COMPLETED" ? "Completed"
          : "Cancelled";
        if (appearance !== targetLabel) return false;
      }
      if (teacherFilter !== "all" && session.teacher.id !== teacherFilter) return false;
      if (classFilter === "one-to-one" && session.group) return false;
      if (classFilter !== "all" && classFilter !== "one-to-one" && session.group?.id !== classFilter) return false;
      if (attendanceFilter === "unmarked" && !session.participants.some((p) => (p.attendance ?? "NOT_MARKED") === "NOT_MARKED")) return false;
      if (attendanceFilter === "marked" && (!session.participants.length || session.participants.some((p) => (p.attendance ?? "NOT_MARKED") === "NOT_MARKED"))) return false;
      if (query) {
        const hay = `${session.title} ${session.location ?? ""} ${session.teacher.name} ${session.group?.name ?? ""} ${session.participants.map((p) => p.learner.name).join(" ")}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      const key = dayKey(session.startsAt);
      if (view === "day") return key === dayKey(baseDate);
      return weekDays.includes(key);
    }).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }, [sessions, search, statusFilter, teacherFilter, classFilter, attendanceFilter, nowMs, view, baseDate, dayKey, weekDays]);

  const hasFilters = Boolean(search || teacherFilter !== "all" || classFilter !== "all" || statusFilter !== "active" || attendanceFilter !== "all");

  function clearFilters() {
    setSearch("");
    setTeacherFilter("all");
    setClassFilter("all");
    setStatusFilter("active");
    setAttendanceFilter("all");
  }

  const grouped = useMemo(() => {
    const map = new Map<string, Session[]>();
    if (view === "week") {
      for (const day of weekDays) map.set(day, []);
    }
    for (const session of filtered) {
      const key = dayKey(session.startsAt);
      map.set(key, [...(map.get(key) ?? []), session]);
    }
    return [...map.entries()];
  }, [filtered, view, weekDays, dayKey]);

  return <main className="page-content">
    <div className="page-heading">
      <div><h1>{t("Timetable")}</h1></div>
      <Button onClick={() => setCreating(true)}><Plus size={15} /> {t("Create session")}</Button>
    </div>
    {error && <div className="auth-error" role="alert" style={{ marginBottom: 14 }}>{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")} aria-label={t("Dismiss error")}><X size={13} /></Button></div>}
    <div className="workflow-toolbar">
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Button variant="ghost" size="sm" onClick={() => setOffset(offset - (view === "day" ? 1 : 7))} aria-label={t("Previous")}><ChevronLeft size={16} /></Button>
        <Button variant="ghost" size="sm" onClick={() => setOffset(0)} aria-label={t("Today")}><CalendarDays size={15} /></Button>
        <Button variant="ghost" size="sm" onClick={() => setOffset(offset + (view === "day" ? 1 : 7))} aria-label={t("Next")}><ChevronRight size={16} /></Button>
        <strong style={{ marginLeft: 6 }}>{view === "day" ? dateLabel(baseDate) : `${dateLabel(baseDate)} – ${dateLabel(new Date(baseDate.getTime() + 6 * 86400000))}`}</strong>
      </div>
      <div className="segmented-control" role="group" aria-label={t("Timetable view")}>
        <Button type="button" variant={view === "day" ? "default" : "ghost"} size="sm" aria-pressed={view === "day"} onClick={() => setView("day")}>{t("Day")}</Button>
        <Button type="button" variant={view === "week" ? "default" : "ghost"} size="sm" aria-pressed={view === "week"} onClick={() => setView("week")}>{t("Week")}</Button>
      </div>
    </div>
    <div className="workflow-toolbar timetable-filters">
      <div className="field"><Label htmlFor="timetable-search">{t("Search")}</Label><label className="search-field"><Search size={14} /><Input id="timetable-search" aria-label={t("Search sessions")} placeholder={t("Search sessions…")} value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
      <div className="field"><Label htmlFor="teacher-filter">{t("Teacher")}</Label><Select id="teacher-filter" value={teacherFilter} onChange={(event) => setTeacherFilter(event.target.value)}><option value="all">{t("All teachers")}</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</Select></div>
      <div className="field"><Label htmlFor="class-filter">{t("Class")}</Label><Select id="class-filter" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option value="all">{t("All classes")}</option>{picker.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}<option value="one-to-one">{t("One-to-one")}</option></Select></div>
      <div className="field"><Label htmlFor="status-filter">{t("Status")}</Label><Select id="status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="active">{t("Open sessions")}</option><option value="all">{t("All statuses")}</option><option value="IN_PROGRESS">{t("In progress")}</option><option value="STARTING_SOON">{t("Starting soon")}</option><option value="SCHEDULED">{t("Scheduled")}</option><option value="COMPLETED">{t("Completed")}</option><option value="CANCELLED">{t("Cancelled")}</option></Select></div>
      <div className="field"><Label htmlFor="attendance-filter">{t("Attendance")}</Label><Select id="attendance-filter" value={attendanceFilter} onChange={(event) => setAttendanceFilter(event.target.value)}><option value="all">{t("All attendance")}</option><option value="unmarked">{t("Needs marking")}</option><option value="marked">{t("All marked")}</option></Select></div>
    </div>
    {hasFilters && (
      <div className="filter-chips mb-3">
        {search && <span className="filter-chip">{t("Search: {query}", { query: search })}<Button variant="ghost" size="sm" onClick={() => setSearch("")} aria-label={t("Clear search")}>×</Button></span>}
        {teacherFilter !== "all" && <span className="filter-chip">{t("Teacher")}: {teachers.find((item) => item.id === teacherFilter)?.name ?? teacherFilter}<Button variant="ghost" size="sm" onClick={() => setTeacherFilter("all")} aria-label={t("Clear teacher filter")}>×</Button></span>}
        {classFilter !== "all" && <span className="filter-chip">{t("Class")}: {classFilter === "one-to-one" ? t("One-to-one") : (picker.groups.find((item) => item.id === classFilter)?.name ?? classFilter)}<Button variant="ghost" size="sm" onClick={() => setClassFilter("all")} aria-label={t("Clear class filter")}>×</Button></span>}
        {statusFilter !== "active" && <span className="filter-chip">{t("Status")}: {t(statusFilter === "all" ? "All statuses" : statusFilter === "IN_PROGRESS" ? "In progress" : statusFilter === "STARTING_SOON" ? "Starting soon" : statusFilter === "SCHEDULED" ? "Scheduled" : statusFilter === "COMPLETED" ? "Completed" : "Cancelled")}<Button variant="ghost" size="sm" onClick={() => setStatusFilter("active")} aria-label={t("Clear status filter")}>×</Button></span>}
        {attendanceFilter !== "all" && <span className="filter-chip">{t("Attendance")}: {t(attendanceFilter === "unmarked" ? "Needs marking" : "All marked")}<Button variant="ghost" size="sm" onClick={() => setAttendanceFilter("all")} aria-label={t("Clear attendance filter")}>×</Button></span>}
        <Button variant="ghost" size="sm" onClick={clearFilters}>{t("Clear filters")}</Button>
      </div>
    )}
    <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground" aria-label={t("Session status legend")}>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" />{t("In progress")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sky-500" />{t("Starting soon")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/30" />{t("Scheduled")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/50" />{t("Completed")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-destructive" />{t("Cancelled")}</span>
    </div>
    {loading ? <div className="panel empty-state"><div className="empty-title">{t("Loading your timetable…")}</div></div>
      : view === "day" && grouped.length === 0 ? <div className="panel empty-state"><div className="empty-icon"><CalendarDays size={19} /></div><div className="empty-title">{hasFilters ? t("No matching sessions") : t("Nothing scheduled here")}</div><div className="empty-copy">{hasFilters ? t("Try another search or filter.") : t("No sessions on this day.")}</div>{hasFilters ? <Button type="button" variant="ghost" onClick={clearFilters}>{t("Clear filters")}</Button> : <Button type="button" onClick={() => setCreating(true)}><Plus size={14} /> {t("Create session")}</Button>}</div>
      : <div className={view === "week" ? "grid gap-3 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7" : "agenda"}>{grouped.map(([day, items]) => <section key={day} className="panel agenda-day">
        <div className="panel-header"><div><div className="panel-title">{dateLabel(`${day}T12:00:00Z`)}</div><p className="panel-subtitle">{t(items.length === 1 ? "{count} session" : "{count} sessions", { count: items.length })}</p></div></div>
        {items.length === 0 ? <p className="empty-copy" style={{ padding: "0 18px 18px" }}>{t("No sessions")}</p> : view === "week" ? <div className="flex flex-col gap-2 px-3 pb-3">{items.map((session) => { const style = sessionAppearance(session, nowMs); return <Link key={session.id} href={`/sessions/${session.id}`} className={`flex flex-col gap-1 rounded-lg border p-2.5 text-xs transition-colors ${style.cardClass}`}>
          <div className="font-semibold text-foreground">{timeLabel(session.startsAt)}–{timeLabel(session.endsAt)}</div>
          <div className="font-bold text-foreground leading-snug">{session.title}</div>
          <div className="text-muted-foreground">{session.group?.name ?? t("Study session")} · {session.teacher.name}</div>
          {session.location && <div className="inline-flex items-center gap-1 text-muted-foreground"><MapPin size={11} />{session.location}</div>}
          <div className="pt-1"><Badge variant={style.badgeVariant}>{t(style.label)}</Badge></div>
        </Link>; })}</div> : <div className="agenda-list">{items.map((session) => { const style = sessionAppearance(session, nowMs); return <Link key={session.id} href={`/sessions/${session.id}`} className={`agenda-row rounded-lg border px-3 transition-colors ${style.cardClass}`}>
          <div className="agenda-time"><strong>{timeLabel(session.startsAt)}</strong><span>{timeLabel(session.endsAt)}</span></div>
          <div className={`agenda-stripe ${style.stripeClass}`} />
          <div className="agenda-copy">
            <div className="agenda-title">{session.title}</div>
            <div className="agenda-meta">{dateLabel(session.startsAt)} · {session.group?.name ?? t("Study session")} · {session.teacher.name}</div>
            <div className="agenda-students">{session.participants.map((participant) => participant.learner.name).join(", ") || t("No students selected")}</div>
          </div>
          {session.location && <span className="agenda-location"><MapPin size={12} />{session.location}</span>}
          <Badge variant={style.badgeVariant}>{t(style.label)}</Badge>
        </Link>; })}</div>}
      </section>)}</div>}
    {creating && <CreateSessionModal picker={picker} teachers={teachers} manager={manager} userId={userId} timezone={timezone} defaultDate={dayKey(baseDate)} onClose={() => setCreating(false)} onSaved={async () => { setCreating(false); await load(); }} />}
  </main>;
}

function localIso(date: string, time: string, timezone: string) {
  return zonedDateTimeToIso(date, time, timezone);
}

function CreateSessionModal({ picker, teachers, manager, userId, timezone, defaultDate, onClose, onSaved }: { picker: Picker; teachers: Teacher[]; manager: boolean; userId: string; timezone: string; defaultDate?: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const today = defaultDate || formatDayKey(new Date(), timezone);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [start, setStart] = useState("17:00");
  const [end, setEnd] = useState("18:30");
  const [location, setLocation] = useState("");
  const [groupId, setGroupId] = useState("");
  const [teacherId, setTeacherId] = useState(userId);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const groups = [...picker.groups, ...(picker.oneToOne.length ? [{ id: "one-to-one", name: t("One-to-one tutoring"), subject: null, isOwn: true, students: picker.oneToOne }] : [])];
  const students = groups.flatMap((group) => group.students);
  const selectedSet = new Set(selected);
  const visibleGroups = groups.map((group) => ({ ...group, students: group.students.filter((student) => student.name.toLowerCase().includes(search.toLowerCase())) })).filter((group) => group.students.length);

  function toggle(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title || groups.find((group) => group.id === groupId)?.name || t("Study session"),
          groupId: groupId && groupId !== "one-to-one" ? groupId : null,
          teacherId: manager ? teacherId : undefined,
          startsAt: localIso(date, start, timezone),
          endsAt: localIso(date, end, timezone),
          location: location || null,
          learnerIds: selected,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create this session.");
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create this session."); }
    finally { setBusy(false); }
  }

  return <DialogShell labelledBy="create-session-heading" description={t("Pick students from your classes first, then from any class in the workspace.")} onClose={onClose}>
    <header className="modal-head"><div><h2 id="create-session-heading">{t("Create a study session")}</h2></div><Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close")}><X size={17} /></Button></header>
    <form className="modal-body" onSubmit={submit}>
      <div className="form-grid">
        <div className="field full"><Label htmlFor="session-title">{t("Session title")} *</Label><Input id="session-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("Study session")} required /></div>
        <div className="field"><Label htmlFor="session-date">{t("Date")} *</Label><Input id="session-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></div>
        <div className="field"><Label htmlFor="session-class">{t("Class (optional)")}</Label><Select id="session-class" value={groupId} onChange={(event) => setGroupId(event.target.value)}><option value="">{t("No class")}</option>{groups.filter((group) => group.id !== "one-to-one").map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</Select></div>
        <div className="field"><Label htmlFor="session-start">{t("Start time")} *</Label><Input id="session-start" type="time" value={start} onChange={(event) => setStart(event.target.value)} required /></div>
        <div className="field"><Label htmlFor="session-end">{t("End time")} *</Label><Input id="session-end" type="time" value={end} onChange={(event) => setEnd(event.target.value)} required /></div>
        <div className="field"><Label htmlFor="session-location">{t("Location or link")}</Label><Input id="session-location" value={location} onChange={(event) => setLocation(event.target.value)} /></div>
        {manager && <div className="field"><Label htmlFor="session-teacher">{t("Responsible teacher")} *</Label><Select id="session-teacher" value={teacherId} onChange={(event) => setTeacherId(event.target.value)}>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</Select></div>}
      </div>
      <div className="picker-head"><div><strong>{t("Students")}</strong><span className="field-hint">{t("{count} selected", { count: selected.length })}</span></div><label className="search-field"><Search size={14} /><Input aria-label={t("Search students")} placeholder={t("Search by name…")} value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
      <div className="picker-chips">{selected.map((id) => { const student = students.find((item) => item.id === id); return <Button key={id} type="button" variant="ghost" size="sm" onClick={() => toggle(id)}>{student?.name ?? id}<X size={11} /></Button>; })}</div>
      <div className="student-picker">
        {visibleGroups.map((group) => <section key={group.id} className="picker-group">
          <div className="picker-group-head"><strong>{group.name}</strong><span>{group.isOwn ? t("Your class") : t("Other class")} · {group.students.length}</span></div>
          {group.students.map((student) => <label key={`${group.id}-${student.id}`} className={`picker-student ${selectedSet.has(student.id) ? "selected" : ""}`}>
            <Checkbox id={`student-${student.id}`} checked={selectedSet.has(student.id)} onCheckedChange={() => toggle(student.id)} />
            <span><strong>{student.name}</strong><small>{student.className}{group.isOwn ? "" : ` · ${t("Name and class only")}`}</small></span>
          </label>)}
        </section>)}
        {!visibleGroups.length && <p className="empty-copy">{t("No students match this search.")}</p>}
      </div>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <div className="modal-actions"><Button variant="ghost" size="sm" type="button" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !date || !start || !end}>{busy ? t("Saving…") : t("Create session")}</Button></div>
    </form>
  </DialogShell>;
}
