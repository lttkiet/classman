"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen, Check, ClipboardList, Clock3, FileText, MapPin, MessageSquare,
  Plus, Send, Trash2, UserCheck, X,
} from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { formatDateTime, formatTime, zonedDateTimeToIso } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";

type Attendance = "NOT_MARKED" | "PRESENT" | "LATE" | "ABSENT_WITH_NOTICE" | "ABSENT_WITHOUT_NOTICE" | "CENTRE_CANCELLED" | "EXCUSED" | "ABSENT";
type Participant = {
  id: string; learnerId: string; attendance: Attendance; noticeGiven: boolean; feeEffect: string | null; feeDelta: number;
  learner: { id: string; name: string; level: string | null };
};
type SessionDetail = {
  id: string; title: string; startsAt: string; endsAt: string; status: string; location: string | null; completedAt: string | null;
  cancelledReason: string | null; canEdit: boolean; isManager: boolean;
  group: { id: string; name: string; subject: string | null } | null;
  teacher: { id: string; name: string };
  covers: { id: string; teacherId: string; teacher: { id: string; name: string } }[];
  participants: Participant[];
  materials: { id: string; title: string; url: string | null; createdAt: string }[];
  notes: { id: string; title: string; content: string; visibility: string; learner: { id: string; name: string }; teacher: { name: string } }[];
  progress: { id: string; subject: string; metric: string | null; score: number | null; note: string | null; visibility: string; learner: { id: string; name: string }; teacher: { name: string } }[];
  assignments: { id: string; status: string; completedAt: string | null; learner: { id: string; name: string }; assignment: { id: string; title: string; dueAt: string | null; description: string | null } }[];
  credits: { id: string; learnerId: string; kind: string; remaining: number; expiresAt: string | null }[];
  enrolments: { id: string; learnerId: string; groupId: string | null; tuitionPlan: { type: string; credits: number | null; expiresAt: string | null } | null }[];
};

const statuses: { value: Attendance; label: string }[] = [
  { value: "PRESENT", label: "Present" },
  { value: "LATE", label: "Late" },
  { value: "ABSENT_WITH_NOTICE", label: "Excused" },
  { value: "ABSENT_WITHOUT_NOTICE", label: "Absent" },
];

export function LessonWorkspace({ sessionId }: { sessionId: string }) {
  const { t, language } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const dt = (value: string) => formatDateTime(value, language, timezone);
  const { confirm } = useConfirmDialog();
  const router = useRouter();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [draft, setDraft] = useState<Record<string, { attendance: Attendance; noticeGiven: boolean; overrideEffect: "" | "CONSUME" | "PRESERVE" | "NONE"; overrideReason: string }>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [centreCancelled, setCentreCancelled] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [tab, setTab] = useState<"materials" | "homework" | "notes" | "progress">("materials");
  const [teachers, setTeachers] = useState<{ id: string; name: string }[]>([]);
  const [coverId, setCoverId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/sessions/${sessionId}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load this lesson.");
      const data = result.data as SessionDetail;
      setSession(data);
      setDraft(Object.fromEntries(data.participants.map((participant) => [participant.learnerId, {
        attendance: participant.attendance,
        noticeGiven: participant.noticeGiven,
        overrideEffect: "",
        overrideReason: "",
      }])));
      if (data.isManager) {
        const teamResponse = await fetch("/api/v1/team", { cache: "no-store" });
        if (teamResponse.ok) {
          const team = await teamResponse.json();
          setTeachers(team.data.map((member: { user: { id: string; name: string } }) => member.user));
        }
      } else {
        setTeachers([]);
      }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this lesson.");
    } finally { setLoading(false); }
  }, [sessionId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const creditsByLearner = useMemo(() => {
    const map: Record<string, number> = {};
    for (const credit of session?.credits ?? []) if (credit.kind === "LESSON") map[credit.learnerId] = (map[credit.learnerId] ?? 0) + credit.remaining;
    return map;
  }, [session]);

  function packageFor(learnerId: string) {
    if (!session) return null;
    const enrolment = session.enrolments.find((item) => item.learnerId === learnerId && (!session.group || item.groupId === session.group.id)) ?? session.enrolments.find((item) => item.learnerId === learnerId);
    return enrolment?.tuitionPlan?.type === "PACKAGE" ? enrolment.tuitionPlan : null;
  }

  function preview(learnerId: string) {
    const choice = draft[learnerId];
    if (!choice || (!centreCancelled && choice.attendance === "NOT_MARKED")) return "";
    if (centreCancelled || choice.attendance === "CENTRE_CANCELLED") return t("Center cancelled — lesson credit preserved");
    const pack = packageFor(learnerId);
    if (!pack) return t("No prepaid package — no lesson credit change");
    if (choice.attendance === "ABSENT_WITH_NOTICE" || choice.attendance === "EXCUSED") return t("Absent with notice — lesson credit preserved");
    if (choice.attendance === "PRESENT" || choice.attendance === "LATE" || choice.attendance === "ABSENT_WITHOUT_NOTICE" || choice.attendance === "ABSENT") {
      const remaining = creditsByLearner[learnerId] ?? 0;
      if (choice.overrideEffect === "PRESERVE") return t("Override — lesson credit preserved");
      if (choice.overrideEffect === "CONSUME") return t("Override — one lesson credit used");
      return remaining > 0 ? t("One lesson credit used · {count} remaining", { count: remaining }) : t("No lesson credits remaining");
    }
    return t("Not marked yet");
  }

  function setChoice(learnerId: string, attendance: Attendance) {
    setDraft((current) => ({ ...current, [learnerId]: { ...current[learnerId], attendance, noticeGiven: attendance === "ABSENT_WITH_NOTICE" } }));
    setDirty(true);
  }

  async function saveAttendance() {
    if (!session) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (session.participants.length === 0 && centreCancelled) {
        const response = await fetch(`/api/v1/sessions/${sessionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "CANCELLED", reason: "Center cancelled" }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not cancel this session.");
        setNotice(t("Session cancelled.")); setDirty(false); await load();
        return;
      }
      const reason = correctionReason.trim();
      const response = await fetch(`/api/v1/sessions/${sessionId}/attendance`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          centreCancelled,
          entries: session.participants.map((participant) => ({
            learnerId: participant.learnerId,
            attendance: draft[participant.learnerId]?.attendance ?? "NOT_MARKED",
            noticeGiven: draft[participant.learnerId]?.noticeGiven ?? false,
            overrideEffect: draft[participant.learnerId]?.overrideEffect || null,
            overrideReason: draft[participant.learnerId]?.overrideReason || (session.completedAt ? reason : "") || null,
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save attendance.");
      setNotice(t("Attendance saved.")); setDirty(false); setCorrectionReason(""); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save attendance."); }
    finally { setBusy(false); }
  }

  async function removeSession() {
    if (!session) return;
    if (!(await confirm({
      title: t("Delete {title}?", { title: session.title }),
      description: t("This permanently removes this session. This cannot be undone."),
      confirmLabel: t("Delete"),
    }))) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/sessions/${sessionId}`, { method: "DELETE" });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "Could not delete this session.");
      }
      router.replace("/timetable");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this session.");
      setBusy(false);
    }
  }

  async function complete() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/sessions/${sessionId}/complete`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not complete this session.");
      setNotice(t("Session completed.")); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not complete this session."); }
    finally { setBusy(false); }
  }

  async function addMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const url = String(form.get("url") ?? "").trim();
    if (!title) return;
    const response = await fetch("/api/v1/materials", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, url: url || null, sessionId }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not add material."); return; }
    (event.target as HTMLFormElement).reset(); await load();
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ learnerId: form.get("learnerId"), sessionId, title: form.get("title"), content: form.get("content"), visibility: form.get("shared") ? "SHARED" : "PRIVATE" }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not add note."); return; }
    (event.target as HTMLFormElement).reset(); await load();
  }

  async function addProgress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const score = String(form.get("score") ?? "").trim();
    const response = await fetch("/api/v1/progress", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        learnerId: form.get("learnerId"), sessionId, subject: form.get("subject"),
        metric: form.get("metric") || null, score: score ? Number(score) : null,
        note: form.get("note") || null, visibility: form.get("shared") ? "SHARED" : "PRIVATE",
      }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not record progress."); return; }
    (event.target as HTMLFormElement).reset(); await load();
  }

  async function addHomework(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const dueAtValue = String(form.get("dueAt") ?? "");
    const dueAt = dueAtValue
      ? zonedDateTimeToIso(dueAtValue.slice(0, 10), dueAtValue.slice(11, 16) || "00:00", timezone)
      : null;
    const response = await fetch("/api/v1/homework", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: form.get("title"), description: form.get("description") || null,
        dueAt,
        learnerIds: session?.participants.map((participant) => participant.learnerId) ?? [],
      }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not add homework."); return; }
    (event.target as HTMLFormElement).reset(); await load();
  }

  async function toggleHomework(targetId: string, current: string) {
    const next = current === "COMPLETED" ? "ASSIGNED" : "COMPLETED";
    const response = await fetch(`/api/v1/homework/${targetId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) });
    if (response.ok) await load();
  }

  async function assignCover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!coverId) return;
    const response = await fetch(`/api/v1/sessions/${sessionId}/cover`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ teacherId: coverId }) });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not assign cover."); else { setCoverId(""); await load(); }
  }

  if (loading) return <main className="page-content"><div className="panel empty-state"><div className="empty-title">{t("Opening the lesson workspace…")}</div></div></main>;
  if (!session) return <main className="page-content"><div className="auth-error">{t(error || "Lesson not found.")}</div><Link href="/timetable" className="text-link">{t("Back to timetable")}</Link></main>;

  return <main className="page-content lesson-workspace">
    <div className="lesson-header">
      <div>
        <div className="eyebrow">{session.group?.subject ?? t("Study session")} · {session.group ? <Link href={`/classes/${session.group.id}`} className="hover:underline">{session.group.name}</Link> : t("Cross-class session")}</div>
        <h1>{session.title}</h1>
        <div className="lesson-meta"><span><Clock3 size={13} /> {dt(session.startsAt)}–{formatTime(session.endsAt, language, timezone)}</span>{session.location && <span><MapPin size={13} />{session.location}</span>}<span><UserCheck size={13} />{session.teacher.name}</span><Badge variant={session.status === "CANCELLED" ? "destructive" : session.status === "COMPLETED" ? "default" : "secondary"}>{t(session.status.toLowerCase())}</Badge></div>
      </div>
      <div className="lesson-actions">
        <Button asChild variant="secondary"><Link href={`/messages?session=${session.id}`}><MessageSquare size={14} /> {t("Message")}</Link></Button>
        {session.canEdit && session.status === "SCHEDULED" && <Button variant="ghost" size="sm" onClick={() => void complete()} disabled={busy}><Check size={14} /> {t("Complete")}</Button>}
        {session.canEdit && <Button type="button" variant="ghost" size="sm" aria-label={t("Delete session")} onClick={() => void removeSession()} disabled={busy}><Trash2 size={14} /></Button>}
      </div>
    </div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    {session.cancelledReason && <div className="transfer-notice" role="status">{t("Cancelled: {reason}", { reason: session.cancelledReason })}</div>}

    <div className="lesson-grid">
      <section className="panel">
        <div className="panel-header"><div><div className="panel-title">{t("Roster and attendance")}</div></div><label className="centre-cancel whitespace-nowrap shrink-0"><Checkbox id="centre-cancel" checked={centreCancelled} onCheckedChange={(checked) => { setCentreCancelled(checked); setDirty(true); }} /><Label htmlFor="centre-cancel" className="check-label whitespace-nowrap">{t("Center cancelled")}</Label></label></div>
        <div className="attendance-list">
          {session.participants.length === 0 && <div className="empty-state"><div className="empty-title">{t("No students yet")}</div></div>}
          {session.participants.map((participant) => {
            const choice = draft[participant.learnerId];
            return <article className={`attendance-card ${choice?.attendance && choice.attendance !== "NOT_MARKED" ? "marked" : ""}`} key={participant.id}>
              <div className="attendance-person"><div className="person-avatar">{participant.learner.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</div><div><strong>{participant.learner.name}</strong></div></div>
              <div className="attendance-buttons" role="group" aria-label={t("Attendance for {name}", { name: participant.learner.name })}>
                {statuses.map((status) => <Button key={status.value} variant={choice?.attendance === status.value ? "default" : "ghost"} size="sm" aria-pressed={choice?.attendance === status.value} data-status={status.value} data-variant={choice?.attendance === status.value ? "default" : "ghost"} className="attendance-option" onClick={() => setChoice(participant.learnerId, status.value)}><span>{t(status.label)}</span></Button>)}
              </div>
              <div className="attendance-preview">{preview(participant.learnerId)}{(creditsByLearner[participant.learnerId] ?? 0) > 0 && packageFor(participant.learnerId) ? ` · ${t("{count} credits", { count: creditsByLearner[participant.learnerId] })}` : ""}</div>
            </article>;
          })}
        </div>
        <div className="attendance-save">
          {session.completedAt && session.canEdit && (
            <div className="field">
              <Label htmlFor="attendance-correction-reason">{t("Correction reason")} *</Label>
              <Input id="attendance-correction-reason" value={correctionReason} onChange={(event) => { setCorrectionReason(event.target.value); setDirty(true); }} placeholder={t("Why is this completed session being corrected?")} maxLength={500} />
            </div>
          )}
          <Button disabled={busy || !session.canEdit || session.status === "CANCELLED" || (session.completedAt && !correctionReason.trim()) || (session.participants.length === 0 && !centreCancelled)} onClick={() => void saveAttendance()}>{busy ? t("Saving…") : t("Save attendance")}</Button>
        </div>
      </section>

      <div className="lesson-side">
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Substitute cover")}</div></div></div>
          <div className="cover-list">{session.covers.map((cover) => <div className="cover-row" key={cover.id}><span>{cover.teacher.name}</span><Badge>{t("Substitute")}</Badge></div>)}{!session.covers.length && <p className="panel-subtitle" style={{ padding: "0 18px 12px" }}>{t("No cover assigned")}</p>}</div>
          {session.canEdit && <form className="cover-form" onSubmit={(event) => void assignCover(event)}><Select aria-label={t("Choose substitute")} value={coverId} onChange={(event) => setCoverId(event.target.value)}><option value="">{t("Select teacher")}</option>{teachers.filter((teacher) => teacher.id !== session.teacher.id).map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</Select><Button variant="ghost" size="sm" disabled={!coverId}><Plus size={13} />{t("Assign")}</Button></form>}
        </section>

        <section className="panel lesson-records">
          <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
            <TabsList className="segmented-control max-w-full overflow-x-auto" aria-label={t("Lesson records")}>
              {(["materials", "homework", "notes", "progress"] as const).map((value) => <TabsTrigger key={value} value={value}>{t(value === "materials" ? "Materials" : value === "homework" ? "Homework" : value === "notes" ? "Notes" : "Progress")}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={tab}>
          {tab === "materials" && <div className="record-panel">
            <form className="inline-form" onSubmit={(event) => void addMaterial(event)}><div className="field"><Label htmlFor="material-title">{t("Material title")}</Label><Input id="material-title" name="title" required /></div><div className="field"><Label htmlFor="material-url">{t("Link")}</Label><Input id="material-url" name="url" type="url" /></div><Button variant="ghost" size="sm" disabled={!session.canEdit}><Plus size={13} />{t("Add")}</Button></form>
            {session.materials.map((material) => <div className="record-line" key={material.id}><FileText size={14} /><div><strong>{material.title}</strong>{material.url && <a href={material.url} target="_blank" rel="noreferrer">{material.url}</a>}</div></div>)}
            {!session.materials.length && <p className="empty-copy">{t("No materials yet")}</p>}
          </div>}
          {tab === "homework" && <div className="record-panel">
            <form className="inline-form" onSubmit={(event) => void addHomework(event)}><div className="field"><Label htmlFor="homework-title">{t("Homework title")}</Label><Input id="homework-title" name="title" required /></div><div className="field"><Label htmlFor="homework-due">{t("Due date")}</Label><Input id="homework-due" name="dueAt" type="datetime-local" /></div><div className="field"><Label htmlFor="homework-description">{t("Instructions")}</Label><Textarea id="homework-description" name="description" /></div><Button variant="ghost" size="sm" disabled={!session.canEdit}><Plus size={13} />{t("Assign")}</Button></form>
            {session.assignments.map((target) => <div className="record-line" key={target.id}><ClipboardList size={14} /><div><strong>{target.assignment.title}</strong><span>{target.learner.name} · {target.assignment.dueAt ? dt(target.assignment.dueAt) : t("No due date")}</span></div><Button variant={target.status === "COMPLETED" ? "default" : "ghost"} size="sm" onClick={() => void toggleHomework(target.id, target.status)}>{t(target.status === "COMPLETED" ? "Completed" : "Mark complete")}</Button></div>)}
            {!session.assignments.length && <p className="empty-copy">{t("No homework yet")}</p>}
          </div>}
          {tab === "notes" && <div className="record-panel">
            <form className="inline-form" onSubmit={(event) => void addNote(event)}><div className="field"><Label htmlFor="note-learner">{t("Student")}</Label><Select id="note-learner" name="learnerId" required>{session.participants.map((participant) => <option key={participant.learnerId} value={participant.learnerId}>{participant.learner.name}</option>)}</Select></div><div className="field"><Label htmlFor="note-title">{t("Note title")}</Label><Input id="note-title" name="title" required /></div><div className="field full"><Label htmlFor="note-content">{t("Note")}</Label><Textarea id="note-content" name="content" required /></div><label className="check-line"><Checkbox id="note-shared" name="shared" /><Label htmlFor="note-shared" className="check-label">{t("Share with teachers")}</Label></label><Button variant="ghost" size="sm" disabled={!session.canEdit}><Plus size={13} />{t("Add")}</Button></form>
            {session.notes.map((note) => <div className="record-line" key={note.id}><BookOpen size={14} /><div><strong>{note.title} · {note.learner.name}</strong><span>{note.content}</span><small>{note.teacher.name} · {t(note.visibility === "SHARED" ? "Shared summary" : "Private note")}</small></div></div>)}
            {!session.notes.length && <p className="empty-copy">{t("No notes yet")}</p>}
          </div>}
          {tab === "progress" && <div className="record-panel">
            <form className="inline-form" onSubmit={(event) => void addProgress(event)}><div className="field"><Label htmlFor="progress-learner">{t("Student")}</Label><Select id="progress-learner" name="learnerId" required>{session.participants.map((participant) => <option key={participant.learnerId} value={participant.learnerId}>{participant.learner.name}</option>)}</Select></div><div className="field"><Label htmlFor="progress-subject">{t("Subject")}</Label><Input id="progress-subject" name="subject" required /></div><div className="field"><Label htmlFor="progress-metric">{t("Skill or focus")}</Label><Input id="progress-metric" name="metric" /></div><div className="field"><Label htmlFor="progress-score">{t("Score")}</Label><Input id="progress-score" name="score" type="number" min="0" max="100" /></div><div className="field full"><Label htmlFor="progress-note">{t("Observation")}</Label><Textarea id="progress-note" name="note" /></div><label className="check-line"><Checkbox id="progress-shared" name="shared" /><Label htmlFor="progress-shared" className="check-label">{t("Share summary")}</Label></label><Button variant="ghost" size="sm" disabled={!session.canEdit}><Plus size={13} />{t("Add")}</Button></form>
            {session.progress.map((item) => <div className="record-line" key={item.id}><Send size={14} /><div><strong>{item.learner.name} · {item.subject}</strong><span>{item.metric ?? t("General progress")} · {item.score === null ? t("No score recorded") : `${item.score}%`}</span>{item.note && <small>{item.note}</small>}</div></div>)}
            {!session.progress.length && <p className="empty-copy">{t("No progress yet")}</p>}
          </div>}
            </TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  </main>;
}
