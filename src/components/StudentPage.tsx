"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { BookOpen, Check, ClipboardList, MessageSquare, Plus, ReceiptText, UserPlus, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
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
  classes: { id: string; name: string; subject: string | null }[];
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

const date = (value: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
const dateTime = (value: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
const money = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);

export function StudentPage({ learnerId }: { learnerId: string }) {
  const { t } = useLanguage();
  const [data, setData] = useState<Detail | null>(null);
  const [tab, setTab] = useState<"overview" | "attendance" | "homework" | "progress" | "fees" | "messages">("overview");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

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
      (event.target as HTMLFormElement).reset(); setNotice(t("Parent contact added.")); await load();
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
    if (!response.ok) setError(result.error ?? "Could not add note."); else { (event.target as HTMLFormElement).reset(); setNotice(t("Note added.")); await load(); }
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
    if (!response.ok) setError(result.error ?? "Could not record progress."); else { (event.target as HTMLFormElement).reset(); setNotice(t("Progress recorded.")); await load(); }
  }

  async function markHomework(targetId: string, status: string) {
    const response = await fetch(`/api/v1/assignments/${targetId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: status === "COMPLETED" ? "ASSIGNED" : "COMPLETED" }) });
    if (response.ok) await load();
  }

  if (loading) return <main className="page-content"><div className="panel empty-state"><div className="empty-title">{t("Loading student…")}</div></div></main>;
  if (!data) return <main className="page-content"><div className="auth-error">{t(error || "Student not found.")}</div><Link href="/learners" className="text-link">{t("Back to students")}</Link></main>;

  return <main className="page-content">
    <div className="page-heading">
      <div>
        <Link href="/learners" className="text-link">← {t("Students")}</Link>
        <div className="eyebrow">{data.classes.map((item) => item.name).join(" · ") || t("Student profile")}</div>
        <h1>{data.learner.name}</h1>
        <p>{data.access === "HISTORY" ? t("You keep the records you authored. Current contacts and new records are private to the current teachers.") : `${data.learner.level ?? t("Level not set")} · ${data.learner.goal ?? t("No learning goal set")}`}</p>
      </div>
      {data.canManage && <div className="lesson-actions"><Button asChild variant="secondary" className="button-secondary"><Link href={`/messages?learner=${learnerId}`}><MessageSquare size={14} />{t("Send update")}</Link></Button><Button asChild className="button-primary"><Link href={`/fees?student=${learnerId}`}><ReceiptText size={14} />{t("Fees")}</Link></Button></div>}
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
        <div className="panel-header"><div><div className="panel-title">{t("Shared overview")}</div><p className="panel-subtitle">{t("Name, classes, contacts, and summaries shared by teachers.")}</p></div></div>
        <div className="detail-grid">
          <div><span>{t("Student")}</span><strong>{data.learner.name}</strong></div>
          <div><span>{t("Level")}</span><strong>{data.learner.level ?? t("Not set")}</strong></div>
          <div><span>{t("Status")}</span><strong className="capitalize">{t(data.learner.status.toLowerCase())}</strong></div>
          <div><span>{t("Current teacher")}</span><strong>{data.learner.assignedTeacher?.name ?? data.enrolments[0]?.teacher?.name ?? t("Not assigned")}</strong></div>
          <div className="full"><span>{t("Classes and enrolments")}</span><div className="chip-row">{data.enrolments.map((enrolment) => <Badge key={enrolment.id}>{enrolment.group?.name ?? enrolment.subject ?? "One-to-one"} · {t(enrolment.status.toLowerCase())}</Badge>)}{!data.enrolments.length && <span className="field-hint">{t("No active enrolments.")}</span>}</div></div>
          {data.learner.goal && <div className="full"><span>{t("Learning goal")}</span><strong>{data.learner.goal}</strong></div>}
          {data.learner.notes && <div className="full"><span>{t("Profile notes")}</span><p>{data.learner.notes}</p></div>}
        </div>
      </section>
      <div style={{ display: "grid", gap: 18 }}>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Parent contacts")}</div><p className="panel-subtitle">{t("The primary contact receives updates by default.")}</p></div></div>
          <div className="contact-list">{data.contacts.map((contact) => <div className="contact-row" key={contact.id}><div className="person-avatar">{contact.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</div><div><strong>{contact.name} {contact.isPrimary && <Badge>{t("Primary")}</Badge>}</strong><span>{contact.relationship} · {contact.email ?? contact.phone ?? t("No contact details")}</span></div></div>)}{!data.contacts.length && <p className="panel-subtitle" style={{ padding: "0 18px 14px" }}>{data.canManage ? t("No contacts yet. Add one so parent updates can be sent.") : t("Contact details are private to current teachers.")}</p>}</div>
          {data.canManage && <form className="inline-form contact-form" onSubmit={(event) => void addContact(event)}>
            <Input name="name" placeholder={t("Contact name")} required />
            <Input name="relationship" placeholder={t("Relationship")} />
            <Input name="email" type="email" placeholder={t("Email")} />
            <Input name="phone" placeholder={t("Phone")} />
            <label className="check-line"><Checkbox id="contact-primary" name="primary" defaultChecked={false} /><Label htmlFor="contact-primary" className="check-label">{t("Primary")}</Label></label>
            <label className="check-line"><Checkbox id="contact-updates" name="updates" defaultChecked /><Label htmlFor="contact-updates" className="check-label">{t("Receives updates")}</Label></label>
            <Button type="submit" disabled={busy}><UserPlus size={13} />{t("Add contact")}</Button>
          </form>}
        </section>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Recent notes and progress")}</div></div></div>
          <div className="record-panel">{data.notes.slice(0, 3).map((note) => <div className="record-line" key={note.id}><BookOpen size={14} /><div><strong>{note.title}</strong><span>{note.content}</span><small>{note.teacher.name} · {t(note.visibility === "SHARED" ? "Shared" : "Private")}</small></div></div>)}{data.progress.slice(0, 3).map((item) => <div className="record-line" key={item.id}><Plus size={14} /><div><strong>{item.subject} · {item.metric ?? t("General")}</strong><span>{item.score === null ? t("No score recorded") : `${item.score}%`}</span><small>{item.teacher.name}</small></div></div>)}{!data.notes.length && !data.progress.length && <p className="empty-copy">{t("No shared summaries yet.")}</p>}</div>
          {data.canManage && <div className="record-panel" style={{ borderTop: "1px solid var(--line)" }}>
            <form className="inline-form" onSubmit={(event) => void addNote(event)}><Input name="title" placeholder={t("Note title")} required /><Textarea name="content" placeholder={t("Write a note for this student")} required /><label className="check-line"><Checkbox id="note-shared" name="shared" /><Label htmlFor="note-shared" className="check-label">{t("Share summary")}</Label></label><Button type="submit"><Plus size={13} />{t("Add note")}</Button></form>
            <form className="inline-form" onSubmit={(event) => void addProgress(event)}><Input name="subject" placeholder={t("Subject")} required /><Input name="metric" placeholder={t("Skill or focus")} /><Input name="score" type="number" min="0" max="100" placeholder={t("Score (optional)")} /><Textarea name="note" placeholder={t("Observation")} /><label className="check-line"><Checkbox id="progress-shared" name="shared" /><Label htmlFor="progress-shared" className="check-label">{t("Share summary")}</Label></label><Button type="submit"><Plus size={13} />{t("Record progress")}</Button></form>
          </div>}
        </section>
      </div>
    </div>}

    {tab === "attendance" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Attendance history")}</div><p className="panel-subtitle">{t("Every record is per student and shows the fee effect that was applied.")}</p></div></div><div className="table-wrap"><Table className="data-table"><thead><tr><th>{t("Date")}</th><th>{t("Session")}</th><th>{t("Teacher")}</th><th>{t("Attendance")}</th><th>{t("Fee effect")}</th></tr></thead><tbody>{data.sessions.map((session) => { const participant = session.participants[0]; return <tr key={session.id}><td>{dateTime(session.startsAt)}</td><td><Link className="text-link" href={`/sessions/${session.id}`}>{session.title}</Link></td><td>{session.teacher.name}</td><td><Badge variant={participant?.attendance?.includes("ABSENT") ? "destructive" : participant?.attendance === "NOT_MARKED" ? "secondary" : "default"}>{t((participant?.attendance ?? "NOT_MARKED").replaceAll("_", " ").toLowerCase())}</Badge></td><td>{participant?.feeEffect ?? "—"}</td></tr>; })}</tbody></Table></div>{!data.sessions.length && <div className="empty-state"><div className="empty-title">{t("No attendance history yet")}</div></div>}</section>}

    {tab === "homework" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Homework")}</div><p className="panel-subtitle">{t("Completion is tracked separately for each student.")}</p></div></div><div className="record-panel">{data.assignments.map((target) => <div className="record-line" key={target.id}><ClipboardList size={14} /><div><strong>{target.assignment.title}</strong><span>{target.assignment.description ?? t("No instructions")}</span><small>{target.assignment.dueAt ? t("Due {date}", { date: date(target.assignment.dueAt) }) : t("No due date")}</small></div><Button variant={target.status === "COMPLETED" ? "default" : "ghost"} size="sm" disabled={!data.canManage} onClick={() => void markHomework(target.id, target.status)}>{t(target.status === "COMPLETED" ? "Completed" : "Mark complete")}</Button></div>)}{!data.assignments.length && <p className="empty-copy">{t("No homework recorded yet.")}</p>}</div></section>}

    {tab === "progress" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Progress history")}</div><p className="panel-subtitle">{t("Scores are optional and never replaced with a made-up value.")}</p></div></div><div className="record-panel">{data.progress.map((item) => <div className="record-line" key={item.id}><Plus size={14} /><div><strong>{item.subject} · {item.metric ?? t("General progress")}</strong><span>{item.score === null ? t("No score recorded") : `${item.score}%`}</span>{item.note && <small>{item.note}</small>}<small>{item.teacher.name} · {date(item.recordedAt)} · {t(item.visibility === "SHARED" ? "Shared summary" : "Private")}</small></div></div>)}{!data.progress.length && <p className="empty-copy">{t("No progress recorded yet.")}</p>}</div></section>}

    {tab === "fees" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Fees and payments")}</div><p className="panel-subtitle">{t("Balances are always per student.")}</p></div>{data.canManage && <Link href={`/fees?student=${learnerId}`} className="text-link">{t("Open fee desk →")}</Link>}</div>
      {data.fees ? <><div className="fee-summary"><div><span>{t("Outstanding")}</span><strong>{money(data.fees.balance)}</strong></div><div><span>{t("Charges due")}</span><strong>{money(data.fees.due)}</strong></div><div><span>{t("Money credit")}</span><strong>{money(data.fees.moneyCredit)}</strong></div><div><span>{t("Lesson credits")}</span><strong>{data.fees.lessonCredit}</strong></div></div>
        <div className="table-wrap"><Table className="data-table"><thead><tr><th>{t("Charge")}</th><th>{t("Amount")}</th><th>{t("Due")}</th><th>{t("Status")}</th></tr></thead><tbody>{data.fees.charges.map((charge) => <tr key={charge.id}><td>{charge.description}</td><td>{money(charge.amount)}</td><td>{charge.dueAt ? date(charge.dueAt) : t("No due date")}</td><td><Badge>{t(charge.status.toLowerCase())}</Badge></td></tr>)}</tbody></Table></div>
        <div className="record-panel">{data.fees.credits.map((credit) => <div className="record-line" key={credit.id}><ReceiptText size={14} /><div><strong>{t(credit.kind === "LESSON" ? "Lesson credit" : "Money credit")} · {credit.remaining}</strong><span>{credit.reason}</span><small>{date(credit.createdAt)}{credit.expiresAt ? ` · ${t("Expires {date}", { date: date(credit.expiresAt) })}` : ""}</small></div></div>)}</div>
      </> : <div className="empty-state"><div className="empty-title">{t("Fees are private")}</div><div className="empty-copy">{t("Only the fee controller and managers can see this student's fees.")}</div></div>}
    </section>}

    {tab === "messages" && <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Message history")}</div><p className="panel-subtitle">{t("Updates, fee notices, and delivery status for this student.")}</p></div>{data.canManage && <Button asChild variant="secondary" className="button-secondary"><Link href={`/messages?learner=${learnerId}`}><MessageSquare size={13} />{t("New update")}</Link></Button>}</div><div className="record-panel">{data.messages.map((message) => <div className="record-line" key={message.id}><MessageSquare size={14} /><div><strong>{message.subject}</strong><span>{t(message.type.replaceAll("_", " ").toLowerCase())} · {t(message.channel.toLowerCase())} · {t(message.status.toLowerCase())}</span><small>{message.sentAt ? dateTime(message.sentAt) : dateTime(message.createdAt)}</small></div></div>)}{!data.messages.length && <p className="empty-copy">{t("No messages sent for this student yet.")}</p>}</div></section>}
      </TabsContent>
    </Tabs>
  </main>;
}
