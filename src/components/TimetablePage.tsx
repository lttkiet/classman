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

type Session = {
  id: string; title: string; startsAt: string; endsAt: string; status: string; location: string | null;
  group?: { id: string; name: string; subject: string | null } | null;
  teacher: { id: string; name: string };
  participants: { learner: { id: string; name: string } }[];
};
type Student = { id: string; name: string; className: string; level: string | null; isOwn: boolean };
type Group = { id: string; name: string; subject: string | null; isOwn: boolean; students: Student[] };
type Picker = { groups: Group[]; oneToOne: Student[] };
type Teacher = { id: string; name: string; role: string };

const dayKey = (date: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(date));
const timeLabel = (date: Date | string) => new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(date));
const dateLabel = (date: Date | string) => new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(date));

export function TimetablePage({ role, userId }: { role: string; userId: string }) {
  const { t } = useLanguage();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [picker, setPicker] = useState<Picker>({ groups: [], oneToOne: [] });
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"day" | "week">("day");
  const [offset, setOffset] = useState(0);
  const [teacherFilter, setTeacherFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const manager = role === "OWNER" || role === "MANAGER";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sessionResponse, pickerResponse, teamResponse] = await Promise.all([
        fetch("/api/v1/sessions", { cache: "no-store" }),
        fetch("/api/v1/students", { cache: "no-store" }),
        fetch("/api/v1/team", { cache: "no-store" }),
      ]);
      const [sessionResult, pickerResult, teamResult] = await Promise.all([sessionResponse.json(), pickerResponse.json(), teamResponse.json()]);
      if (!sessionResponse.ok) throw new Error(sessionResult.error ?? "Could not load the timetable.");
      if (!pickerResponse.ok) throw new Error(pickerResult.error ?? "Could not load students.");
      setSessions(sessionResult.data ?? []);
      setPicker(pickerResult.data ?? { groups: [], oneToOne: [] });
      setTeachers(teamResponse.ok ? (teamResult.data ?? []).map((member: { user: Teacher; role: string }) => ({ ...member.user, role: member.role })) : []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the timetable.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const baseDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getTime() + offset * 86400000);
  }, [offset]);

  const filtered = useMemo(() => {
    return sessions.filter((session) => {
      if (session.status === "CANCELLED") return false;
      if (teacherFilter !== "all" && session.teacher.id !== teacherFilter) return false;
      if (classFilter !== "all" && session.group?.id !== classFilter) return false;
      const key = dayKey(session.startsAt);
      if (view === "day") return key === dayKey(baseDate);
      const start = dayKey(baseDate);
      const end = dayKey(new Date(baseDate.getTime() + 6 * 86400000));
      return key >= start && key <= end;
    }).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }, [sessions, teacherFilter, classFilter, view, baseDate]);

  const grouped = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const session of filtered) {
      const key = dayKey(session.startsAt);
      map.set(key, [...(map.get(key) ?? []), session]);
    }
    return [...map.entries()];
  }, [filtered]);

  return <main className="page-content">
    <div className="page-heading">
      <div><div className="eyebrow">{t("Your teaching week")}</div><h1>{t("Timetable")}</h1><p>{t("Class lessons and cross-class study sessions, with dates shown alongside times.")}</p></div>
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
        <Button variant={view === "day" ? "default" : "ghost"} size="sm" onClick={() => setView("day")}>{t("Day")}</Button>
        <Button variant={view === "week" ? "default" : "ghost"} size="sm" onClick={() => setView("week")}>{t("Week")}</Button>
      </div>
    </div>
    <div className="workflow-toolbar timetable-filters">
      <div className="field"><Label htmlFor="teacher-filter">{t("Filter by teacher")}</Label><Select id="teacher-filter" value={teacherFilter} onChange={(event) => setTeacherFilter(event.target.value)}><option value="all">{t("All teachers")}</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</Select></div>
      <div className="field"><Label htmlFor="class-filter">{t("Filter by class")}</Label><Select id="class-filter" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option value="all">{t("All classes")}</option>{picker.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</Select></div>
    </div>
    {loading ? <div className="panel empty-state"><div className="empty-title">{t("Loading your timetable…")}</div></div>
      : grouped.length === 0 ? <div className="panel empty-state"><div className="empty-icon"><CalendarDays size={19} /></div><div className="empty-title">{t("Nothing scheduled here")}</div><div className="empty-copy">{t("Create a study session or set a weekly class pattern to fill this day.")}</div><Button><Plus size={14} /> {t("Create session")}</Button></div>
      : <div className="agenda">{grouped.map(([day, items]) => <section key={day} className="panel agenda-day">
        <div className="panel-header"><div><div className="panel-title">{dateLabel(`${day}T12:00:00Z`)}</div><p className="panel-subtitle">{t(items.length === 1 ? "{count} session" : "{count} sessions", { count: items.length })}</p></div></div>
        <div className="agenda-list">{items.map((session) => <Link key={session.id} href={`/sessions/${session.id}`} className="agenda-row">
          <div className="agenda-time"><strong>{timeLabel(session.startsAt)}</strong><span>{timeLabel(session.endsAt)}</span></div>
          <div className={`agenda-stripe ${session.group ? "class" : "study"}`} />
          <div className="agenda-copy">
            <div className="agenda-title">{session.title}</div>
            <div className="agenda-meta">{dateLabel(session.startsAt)} · {session.group?.name ?? t("Study session")} · {session.teacher.name}</div>
            <div className="agenda-students">{session.participants.map((participant) => participant.learner.name).join(", ") || t("No students selected")}</div>
          </div>
          {session.location && <span className="agenda-location"><MapPin size={12} />{session.location}</span>}
          <Badge variant={session.status === "COMPLETED" ? "default" : "secondary"}>{t(session.status.replaceAll("_", " ").toLowerCase())}</Badge>
        </Link>)}</div>
      </section>)}</div>}
    {creating && <CreateSessionModal picker={picker} teachers={teachers} manager={manager} userId={userId} onClose={() => setCreating(false)} onSaved={async () => { setCreating(false); await load(); }} />}
  </main>;
}

function localIso(date: string, time: string) {
  return new Date(`${date}T${time}:00+07:00`).toISOString();
}

function CreateSessionModal({ picker, teachers, manager, userId, onClose, onSaved }: { picker: Picker; teachers: Teacher[]; manager: boolean; userId: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const today = dayKey(new Date());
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
          startsAt: localIso(date, start),
          endsAt: localIso(date, end),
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

  return <DialogShell labelledBy="create-session-heading" onClose={onClose}>
    <header className="modal-head"><div><h2 id="create-session-heading">{t("Create a study session")}</h2><p>{t("Pick students from your classes first, then from any class in the workspace.")}</p></div><Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close")}><X size={17} /></Button></header>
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
      <div className="picker-chips">{selected.map((id) => { const student = students.find((item) => item.id === id); return <Button key={id} type="button" variant="ghost" size="sm" onClick={() => toggle(id)}>{student?.name ?? id}<X size={11} /></Button>; })}{selected.length === 0 && <span className="field-hint">{t("No students selected yet.")}</span>}</div>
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
