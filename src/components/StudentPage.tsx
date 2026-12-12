"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { BookOpen, Check, ClipboardList, MessageSquare, Pencil, Plus, ReceiptText, Trash2, UserPlus, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { DialogShell } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { formatDateTime, formatMediumDate, formatMoney } from "@/lib/format";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

type Detail = {
  access: "FULL" | "HISTORY";
  canManage: boolean;
  learner: { id: string; name: string; level: string | null; goal: string | null; notes: string | null; email: string | null; phone: string | null; status: string; assignedTeacher: { id: string; name: string } | null };
  contacts: { id: string; name: string; relationship: string; email: string | null; phone: string | null; isPrimary: boolean; receivesUpdates: boolean }[];
  enrolments: { id: string; subject: string | null; level: string | null; status: string; startDate: string; endDate: string | null; group: { id: string; name: string; subject: string | null } | null; teacher: { name: string } | null; tuitionPlan: { type: string; amount: number; credits: number | null; periodType: string | null } | null }[];
  classes: { id: string; name: string; subject: string | null; isGroup: boolean }[];
  sessions: { id: string; title: string; startsAt: string; status: string; teacher: { name: string }; participants: { attendance: string; feeEffect: string | null }[]; group: { name: string } | null }[];
  notes: { id: string; title: string; content: string; visibility: string; createdAt: string; teacher: { name: string } }[];
  progress: { id: string; subject: string; metric: string | null; score: number | null; note: string | null; visibility: string; recordedAt: string; teacher: { name: string } }[];
  assignments: { id: string; status: string; completedAt: string | null; assignment: { title: string; dueAt: string | null; description: string | null } }[];
  messages: { id: string; subject: string; type: string; status: string; channel: string; sentAt: string | null; createdAt: string; recipients: { parentContact: { name: string } | null }[] }[];
  fees: null | {
    due: number; moneyCredit: number; lessonCredit: number; balance: number;
    charges: { id: string; description: string; amount: number; dueAt: string | null; status: string; allocations: { amount: number; payment: { reversedAt: string | null } }[] }[];
    credits: { id: string; kind: string; quantity: number; remaining: number; reason: string; createdAt: string; expiresAt: string | null }[];
    payments: { id: string; amount: number; method: string; recordedAt: string; reference: string | null; recordedBy: { name: string } }[];
  };
};

export function StudentPage({ learnerId }: { learnerId: string }) {
  const { t, language } = useLanguage();
  const { timezone, currency } = useWorkspaceFormat();
  const { confirm } = useConfirmDialog();
  const router = useRouter();
  const date = (value: string) => formatMediumDate(value, language, timezone);
  const dateTime = (value: string) => formatDateTime(value, language, timezone);
  const money = (value: number) => formatMoney(value, currency, language);
  const [data, setData] = useState<Detail | null>(null);
  const [tab, setTab] = useState<"overview" | "attendance" | "homework" | "progress" | "fees" | "messages">("overview");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [addingContact, setAddingContact] = useState(false);
  const [addingNote, setAddingNote] = useState(false);
  const [addingProgress, setAddingProgress] = useState(false);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editLevel, setEditLevel] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [editGoal, setEditGoal] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/students/${learnerId}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load this student.");
      setData(result.data);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load this student."); }
    finally { setLoading(false); }
  }, [learnerId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function addContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/parent-contacts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnerId, name: form.get("name"), relationship: form.get("relationship") || "Parent",
          email: form.get("email") || null, phone: form.get("phone") || null,
          isPrimary: Boolean(form.get("primary")), receivesUpdates: Boolean(form.get("updates")),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not add this contact.");
      (event.target as HTMLFormElement).reset(); setNotice(t("Parent contact added.")); setAddingContact(false); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add this contact."); }
    finally { setBusy(false); }
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ learnerId, title: form.get("title"), content: form.get("content"), visibility: form.get("shared") ? "SHARED" : "PRIVATE" }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not add note."); else { (event.target as HTMLFormElement).reset(); setNotice(t("Note added.")); setAddingNote(false); await load(); }
  }

  async function addProgress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const score = String(form.get("score") ?? "").trim();
    const response = await fetch("/api/v1/progress", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ learnerId, subject: form.get("subject"), metric: form.get("metric") || null, score: score ? Number(score) : null, note: form.get("note") || null, visibility: form.get("shared") ? "SHARED" : "PRIVATE" }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not record progress."); else { (event.target as HTMLFormElement).reset(); setNotice(t("Progress recorded.")); setAddingProgress(false); await load(); }
  }

  async function markHomework(targetId: string, status: string) {
    const response = await fetch(`/api/v1/homework/${targetId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: status === "COMPLETED" ? "ASSIGNED" : "COMPLETED" }) });
    if (response.ok) await load();
  }

  function openEdit() {
    if (!data) return;
    setEditName(data.learner.name);
    setEditEmail(data.learner.email ?? "");
    setEditPhone(data.learner.phone ?? "");
    setEditLevel(data.learner.level ?? "");
    setEditStatus(data.learner.status || "ACTIVE");
    setEditGoal(data.learner.goal ?? "");
    setEditNotes(data.learner.notes ?? "");
    setEditing(true);
  }

  async function saveStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/students/${learnerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          email: editEmail || null,
          phone: editPhone || null,
          level: editLevel || null,
          status: editStatus,
          goal: editGoal || null,
          notes: editNotes || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update this student.");
      setEditing(false);
      setNotice(t("Student updated."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this student.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteStudent() {
    if (!data) return;
    if (!(await confirm({
      title: t("Delete {name}?", { name: data.learner.name }),
      description: t("This permanently removes this student and their records. This cannot be undone."),
      confirmLabel: t("Delete"),
    }))) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/students/${learnerId}`, { method: "DELETE" });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "Could not delete this student.");
      }
      router.replace("/students");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this student.");
      setBusy(false);
    }
  }

  if (loading) return <main className="page-content"><div className="panel empty-state"><div className="empty-title">{t("Loading student…")}</div></div></main>;
  if (!data) return <main className="page-content"><div className="auth-error">{t(error || "Student not found.")}</div><Link href="/students" className="text-link">{t("Back to students")}</Link></main>;

  return <main className="page-content">
    <div className="page-heading">
      <div>
        <h1>{data.learner.name}</h1>
        <p>{data.access === "HISTORY" ? t("You keep the records you authored. Current contacts and new records are private to the current teachers.") : `${data.learner.level ?? t("Level not set")} · ${data.learner.goal ?? t("No learning goal set")}`}</p>
      </div>
      {data.canManage && <div className="lesson-actions"><Button type="button" variant="outline" onClick={openEdit}><Pencil size={14} />{t("Edit")}</Button><Button asChild variant="secondary"><Link href={`/messages?learner=${learnerId}`}><MessageSquare size={14} />{t("Message")}</Link></Button><Button asChild><Link href={`/fees?student=${learnerId}`}><ReceiptText size={14} />{t("Fees")}</Link></Button><Button type="button" variant="ghost" size="sm" aria-label={t("Delete student")} onClick={() => void deleteStudent()}><Trash2 size={14} /></Button></div>}
    </div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)} className="student-tabs">
      <TabsList className="segmented-control" aria-label={t("Student sections")}>
        {(["overview", "attendance", "homework", "progress", "fees", "messages"] as const).map((value) => <TabsTrigger key={value} value={value}>{t(value === "overview" ? "Overview" : value === "attendance" ? "Attendance" : value === "homework" ? "Homework" : value === "progress" ? "Progress" : value === "fees" ? "Fees" : "Messages")}</TabsTrigger>)}
      </TabsList>
      <TabsContent value={tab}>
    {tab === "overview" && <div className="dashboard-grid" style={{ gridTemplateColumns: "minmax(0,1.3fr) minmax(280px,.8fr)", alignItems: "start" }}>
      <section className="panel">
                <div className="detail-grid">
          <div><span>{t("Level")}</span><strong>{data.learner.level ?? t("Not set")}</strong></div>
          <div><span>{t("Status")}</span><strong className="capitalize">{t(data.learner.status.toLowerCase())}</strong></div>
          <div><span>{t("Current teacher")}</span><strong>{data.learner.assignedTeacher?.name ?? data.enrolments[0]?.teacher?.name ?? t("Not assigned")}</strong></div>
          <div className="full"><span>{t("Classes and enrolments")}</span><div className="chip-row">{data.classes.map((entry) => entry.isGroup ? <Link key={entry.id} href={`/classes/${entry.id}`}><Badge className="hover:opacity-85">{entry.name} · {t("active")}</Badge></Link> : <Badge key={entry.id}>{entry.name} · {t("active")}</Badge>)}{!data.classes.length && <span className="field-hint">{t("No classes yet")}</span>}</div></div>
          {data.learner.goal && <div className="full"><span>{t("Learning goal")}</span><strong>{data.learner.goal}</strong></div>}
          {data.learner.notes && <div className="full"><span>{t("Profile notes")}</span><p>{data.learner.notes}</p></div>}
        </div>
      </section>
      <div style={{ display: "grid", gap: 18 }}>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Parent contacts")}</div></div>{data.canManage && <Button variant="ghost" size="sm" aria-expanded={addingContact} onClick={() => setAddingContact((open) => !open)}>{addingContact ? t("Cancel") : <><Plus size={13} />{t("Add contact")}</>}</Button>}</div>
          <div className="contact-list">{data.contacts.map((contact) => <div className="contact-row" key={contact.id}><div className="person-avatar">{contact.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</div><div><strong>{contact.name} {contact.isPrimary && <Badge>{t("Primary")}</Badge>}</strong><span>{contact.relationship} · {contact.email ?? contact.phone ?? t("No contact details")}</span></div></div>)}{!data.contacts.length && <p className="panel-subtitle" style={{ padding: "0 18px 14px" }}>{data.canManage ? t("No contacts yet") : t("Contact details are private to current teachers.")}</p>}</div>
          {data.canManage && addingContact && <form className="inline-form contact-form" onSubmit={(event) => void addContact(event)}>
            <div className="field"><Label htmlFor="contact-name">{t("Name")}</Label><Input id="contact-name" name="name" required /></div>
            <div className="field"><Label htmlFor="contact-relationship">{t("Relationship")}</Label><Input id="contact-relationship" name="relationship" /></div>
            <div className="field"><Label htmlFor="contact-email">{t("Email")}</Label><Input id="contact-email" name="email" type="email" /></div>
            <div className="field"><Label htmlFor="contact-phone">{t("Phone")}</Label><Input id="contact-phone" name="phone" /></div>
            <label className="check-line"><Checkbox id="contact-primary" name="primary" defaultChecked={false} /><Label htmlFor="contact-primary" className="check-label">{t("Primary")}</Label></label>
            <label className="check-line"><Checkbox id="contact-updates" name="updates" defaultChecked /><Label htmlFor="contact-updates" className="check-label">{t("Receives updates")}</Label></label>
            <Button type="submit" disabled={busy}><UserPlus size={13} />{t("Add contact")}</Button>
          </form>}
        </section>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Recent notes and progress")}</div></div>{data.canManage && <div className="panel-header-actions">
            <Button variant="ghost" size="sm" aria-expanded={addingNote} onClick={() => setAddingNote((open) => !open)}>{addingNote ? t("Cancel") : <><BookOpen size={13} />{t("Add note")}</>}</Button>
            <Button variant="ghost" size="sm" aria-expanded={addingProgress} onClick={() => setAddingProgress((open) => !open)}>{addingProgress ? t("Cancel") : <><Plus size={13} />{t("Add progress")}</>}</Button>
          </div>}</div>
          <div className="record-panel">{data.notes.slice(0, 3).map((note) => <div className="record-line" key={note.id}><BookOpen size={14} /><div><strong>{note.title}</strong><span>{note.content}</span><small>{note.teacher.name} · {t(note.visibility === "SHARED" ? "Shared" : "Private")}</small></div></div>)}{data.progress.slice(0, 3).map((item) => <div className="record-line" key={item.id}><Plus size={14} /><div><strong>{item.subject} · {item.metric ?? t("General")}</strong><span>{item.score === null ? t("No score recorded") : `${item.score}%`}</span><small>{item.teacher.name}</small></div></div>)}{!data.notes.length && !data.progress.length && <p className="empty-copy">{t("No summaries yet")}</p>}</div>
          {data.canManage && (addingNote || addingProgress) && <div className="record-panel" style={{ borderTop: "1px solid var(--line)" }}>
            {addingNote && <form className="inline-form" onSubmit={(event) => void addNote(event)}><div className="field full"><Label htmlFor="student-note-title">{t("Title")}</Label><Input id="student-note-title" name="title" required /></div><div className="field full"><Label htmlFor="student-note-content">{t("Note")}</Label><Textarea id="student-note-content" name="content" required /></div><label className="check-line"><Checkbox id="note-shared" name="shared" /><Label htmlFor="note-shared" className="check-label">{t("Share summary")}</Label></label><Button type="submit"><Plus size={13} />{t("Add note")}</Button></form>}
            {addingProgress && <form className="inline-form" onSubmit={(event) => void addProgress(event)}><div className="field"><Label htmlFor="progress-subject">{t("Subject")}</Label><Input id="progress-subject" name="subject" required /></div><div className="field"><Label htmlFor="progress-metric">{t("Focus")}</Label><Input id="progress-metric" name="metric" /></div><div className="field"><Label htmlFor="progress-score">{t("Score")}</Label><Input id="progress-score" name="score" type="number" min="0" max="100" /></div><div className="field full"><Label htmlFor="progress-note">{t("Observation")}</Label><Textarea id="progress-note" name="note" /></div><label className="check-line"><Checkbox id="progress-shared" name="shared" /><Label htmlFor="progress-shared" className="check-label">{t("Share summary")}</Label></label><Button type="submit"><Plus size={13} />{t("Add progress")}</Button></form>}
          </div>}
        </section>
      </div>
    </div>}

    {tab === "attendance" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Attendance history")}</div></div></div><div className="table-wrap"><Table className="data-table compact-table"><thead><tr><th>{t("Date")}</th><th>{t("Session")}</th><th className="hidden md:table-cell">{t("Teacher")}</th><th>{t("Attendance")}</th><th className="hidden md:table-cell">{t("Fee effect")}</th></tr></thead><tbody>{data.sessions.map((session) => { const participant = session.participants[0]; return <tr key={session.id}><td>{dateTime(session.startsAt)}</td><td><Link className="text-link" href={`/sessions/${session.id}`}>{session.title}</Link></td><td className="hidden md:table-cell">{session.teacher.name}</td><td><Badge variant={participant?.attendance?.includes("ABSENT") ? "destructive" : participant?.attendance === "LATE" ? "warning" : participant?.attendance === "NOT_MARKED" ? "secondary" : "default"}>{t((participant?.attendance ?? "NOT_MARKED").replaceAll("_", " ").toLowerCase())}</Badge></td><td className="hidden md:table-cell">{participant?.feeEffect ?? "—"}</td></tr>; })}</tbody></Table></div>{!data.sessions.length && <div className="empty-state"><div className="empty-title">{t("No attendance history yet")}</div></div>}</section>}

    {tab === "homework" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Homework")}</div></div></div><div className="record-panel">{data.assignments.map((target) => <div className="record-line" key={target.id}><ClipboardList size={14} /><div><strong>{target.assignment.title}</strong><span>{target.assignment.description ?? t("No instructions")}</span><small>{target.assignment.dueAt ? t("Due {date}", { date: date(target.assignment.dueAt) }) : t("No due date")}</small></div><Button variant={target.status === "COMPLETED" ? "default" : "ghost"} size="sm" disabled={!data.canManage} onClick={() => void markHomework(target.id, target.status)}>{t(target.status === "COMPLETED" ? "Completed" : "Mark complete")}</Button></div>)}{!data.assignments.length && <p className="empty-copy">{t("No homework yet")}</p>}</div></section>}

    {tab === "progress" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Progress history")}</div></div></div><div className="record-panel">{data.progress.map((item) => <div className="record-line" key={item.id}><Plus size={14} /><div><strong>{item.subject} · {item.metric ?? t("General progress")}</strong><span>{item.score === null ? t("No score recorded") : `${item.score}%`}</span>{item.note && <small>{item.note}</small>}<small>{item.teacher.name} · {date(item.recordedAt)} · {t(item.visibility === "SHARED" ? "Shared summary" : "Private")}</small></div></div>)}{!data.progress.length && <p className="empty-copy">{t("No progress yet")}</p>}</div></section>}

    {tab === "fees" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Fees and payments")}</div></div>{data.canManage && <Link href={`/fees?student=${learnerId}`} className="text-link">{t("Open fee desk →")}</Link>}</div>
      {data.fees ? <><div className="fee-summary"><div><span>{t("Outstanding")}</span><strong>{money(data.fees.balance)}</strong></div><div><span>{t("Charges due")}</span><strong>{money(data.fees.due)}</strong></div><div><span>{t("Money credit")}</span><strong>{money(data.fees.moneyCredit)}</strong></div><div><span>{t("Lesson credits")}</span><strong>{data.fees.lessonCredit}</strong></div></div>
        <div className="table-wrap"><Table className="data-table compact-table"><thead><tr><th>{t("Charge")}</th><th>{t("Amount")}</th><th>{t("Due")}</th><th>{t("Status")}</th></tr></thead><tbody>{data.fees.charges.map((charge) => <tr key={charge.id}><td>{charge.description}</td><td>{money(charge.amount)}</td><td>{charge.dueAt ? date(charge.dueAt) : t("No due date")}</td><td><Badge>{t(charge.status.toLowerCase())}</Badge></td></tr>)}</tbody></Table></div>
        <div className="record-panel">{data.fees.credits.map((credit) => <div className="record-line" key={credit.id}><ReceiptText size={14} /><div><strong>{t(credit.kind === "LESSON" ? "Lesson credit" : "Money credit")} · {credit.remaining}</strong><span>{credit.reason}</span><small>{date(credit.createdAt)}{credit.expiresAt ? ` · ${t("Expires {date}", { date: date(credit.expiresAt) })}` : ""}</small></div></div>)}</div>
      </> : <div className="empty-state"><div className="empty-title">{t("Fees are private")}</div><div className="empty-copy">{t("Only the fee controller and managers can see this student's fees.")}</div></div>}
    </section>}

    {tab === "messages" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Message history")}</div></div></div><div className="record-panel">{data.messages.map((message) => <div className="record-line" key={message.id}><MessageSquare size={14} /><div><strong>{message.subject}</strong><span>{t(message.type.replaceAll("_", " ").toLowerCase())} · {t(message.channel.toLowerCase())} · {t(message.status.toLowerCase())}</span><small>{message.sentAt ? dateTime(message.sentAt) : dateTime(message.createdAt)}</small></div></div>)}{!data.messages.length && <p className="empty-copy">{t("No messages yet")}</p>}</div></section>}
      </TabsContent>
    </Tabs>

    {editing && <DialogShell labelledBy="edit-student-heading" onClose={() => setEditing(false)}>
      <header className="modal-head"><div><h2 id="edit-student-heading">{t("Edit student")}</h2></div><Button variant="ghost" size="sm" onClick={() => setEditing(false)} aria-label={t("Close")}><X size={17} /></Button></header>
      <form className="modal-body" onSubmit={(event) => void saveStudent(event)}>
        <div className="form-grid">
          <div className="field"><Label htmlFor="edit-student-name">{t("Student name")} *</Label><Input id="edit-student-name" value={editName} onChange={(event) => setEditName(event.target.value)} required minLength={2} maxLength={120} /></div>
          <div className="field"><Label htmlFor="edit-student-email">{t("Email")}</Label><Input id="edit-student-email" type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} /></div>
          <div className="field"><Label htmlFor="edit-student-phone">{t("Phone")}</Label><Input id="edit-student-phone" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} /></div>
          <div className="field"><Label htmlFor="edit-student-level">{t("Current level")}</Label><Input id="edit-student-level" value={editLevel} onChange={(event) => setEditLevel(event.target.value)} /></div>
          <div className="field full"><Label htmlFor="edit-student-status">{t("Status")}</Label><Select id="edit-student-status" value={editStatus} onChange={(event) => setEditStatus(event.target.value)}><option value="ACTIVE">{t("Active")}</option><option value="ARCHIVED">{t("Archived")}</option></Select></div>
          <div className="field full"><Label htmlFor="edit-student-goal">{t("Learning goal")}</Label><Textarea id="edit-student-goal" value={editGoal} onChange={(event) => setEditGoal(event.target.value)} /></div>
          <div className="field full"><Label htmlFor="edit-student-notes">{t("Notes")}</Label><Textarea id="edit-student-notes" value={editNotes} onChange={(event) => setEditNotes(event.target.value)} /></div>
        </div>
        <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>{t("Cancel")}</Button><Button type="submit" loading={busy}>{busy ? t("Saving…") : t("Save changes")}</Button></div>
      </form>
    </DialogShell>}
  </main>;
}
