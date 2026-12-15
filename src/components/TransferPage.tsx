"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowRight, ArrowRightLeft, Check, Clock3, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { formatMediumDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type Person = { id: string; name: string };
type Learner = { id: string; name: string };
type ClassRow = { id: string; name: string; subject: string | null; _count?: { enrolments: number } };
type EnrolmentRow = { id: string; subject: string | null; groupId: string | null; learner: Learner; group: { id: string; name: string } | null; teacher: Person | null };
type Transfer = {
  id: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED";
  message: string | null;
  responseMessage: string | null;
  createdAt: string;
  respondedAt: string | null;
  learner: Learner | null;
  group: { id: string; name: string; subject: string | null } | null;
  enrolment: { id: string; subject: string | null; learner: Learner; group: { id: string; name: string } | null; teacher: Person | null } | null;
  requester: Person;
  targetTeacher: Person;
};
type TransferData = { requests: Transfer[]; classes: ClassRow[]; enrolments: EnrolmentRow[]; teachers: Person[] };

const statusLabel: Record<Transfer["status"], string> = { PENDING: "Awaiting response", ACCEPTED: "Accepted", DECLINED: "Declined", CANCELLED: "Cancelled" };

export function TransferPage({ role, userId }: { role: string; userId: string }) {
  const { t } = useLanguage();
  const [data, setData] = useState<TransferData>({ requests: [], classes: [], enrolments: [], teachers: [] });
  const [scope, setScope] = useState<"CLASS" | "ENROLMENT">("CLASS");
  const [groupId, setGroupId] = useState("");
  const [enrolmentId, setEnrolmentId] = useState("");
  const [targetTeacherId, setTargetTeacherId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const manager = role === "OWNER" || role === "MANAGER";

  const load = useCallback(async () => {
    const response = await fetch("/api/v1/transfers", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not load transfer requests.");
    setData(result.data);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(load).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load transfer requests.");
    });
    return () => { active = false; };
  }, [load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          groupId: scope === "CLASS" ? groupId : null,
          enrolmentId: scope === "ENROLMENT" ? enrolmentId : null,
          targetTeacherId,
          message,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not send request.");
      setGroupId(""); setEnrolmentId(""); setTargetTeacherId(""); setMessage("");
      setNotice(t("Transfer request sent."));
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not send request."); }
    finally { setBusy(false); }
  }

  async function respond(id: string, action: "accept" | "decline" | "cancel") {
    setBusyId(id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/transfers/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update request.");
      setNotice(action === "accept" ? t("Transfer accepted.") : action === "decline" ? t("Request declined.") : t("Request cancelled."));
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update request."); }
    finally { setBusyId(""); }
  }

  const incoming = data.requests.filter((request) => request.targetTeacher.id === userId);
  const outgoing = data.requests.filter((request) => request.requester.id === userId && request.status === "PENDING");
  const history = data.requests.filter((request) => request.status !== "PENDING");

  return <main className="page-content">
    <div className="page-heading"><div><div className="eyebrow">{t("Teaching team")}</div><h1>{t("Class and enrolment transfers")}</h1></div></div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")} aria-label={t("Dismiss error")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}

    {!manager && <section className="panel transfer-compose">
      <div className="panel-header"><div><div className="panel-title">{t("Request a handoff")}</div></div><div className="transfer-icon"><ArrowRightLeft size={17} /></div></div>
      <form className="transfer-form" onSubmit={(event) => void create(event)}>
        <fieldset className="target-choice"><legend>{t("Transfer")}</legend><div className="segmented-control">{(["CLASS", "ENROLMENT"] as const).map((value) => <Button key={value} type="button" variant={scope === value ? "default" : "ghost"} size="sm" onClick={() => setScope(value)}>{t(value === "CLASS" ? "Whole class" : "One enrolment")}</Button>)}</div></fieldset>
        {scope === "CLASS" ? <div className="field"><Label htmlFor="transfer-class">{t("Class")}</Label><Select id="transfer-class" required value={groupId} onChange={(event) => setGroupId(event.target.value)}><option value="">{t("Choose a class…")}</option>{data.classes.map((row) => <option key={row.id} value={row.id}>{row.name}{row.subject ? ` · ${row.subject}` : ""}{row._count ? ` · ${t(row._count.enrolments === 1 ? "{count} student" : "{count} students", { count: row._count.enrolments })}` : ""}</option>)}</Select></div>
          : <div className="field"><Label htmlFor="transfer-enrolment">{t("Enrolment")}</Label><Select id="transfer-enrolment" required value={enrolmentId} onChange={(event) => setEnrolmentId(event.target.value)}><option value="">{t("Choose an enrolment…")}</option>{data.enrolments.map((row) => <option key={row.id} value={row.id}>{row.learner.name} · {row.group?.name ?? row.subject ?? t("One-to-one")}</option>)}</Select></div>}
        <div className="field"><Label htmlFor="transfer-teacher">{t("Transfer to")}</Label><Select id="transfer-teacher" required value={targetTeacherId} onChange={(event) => setTargetTeacherId(event.target.value)}><option value="">{t("Choose a teacher…")}</option>{data.teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</Select></div>
        <div className="field transfer-message"><Label htmlFor="transfer-message">{t("Note")} <span className="optional-label">{t("Optional")}</span></Label><Textarea id="transfer-message" maxLength={500} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={t("Note")} /></div>
        <div className="transfer-submit"><Button disabled={busy || !targetTeacherId || (scope === "CLASS" ? !groupId : !enrolmentId)}>{busy ? t("Sending…") : t("Send")}<ArrowRight size={14} /></Button></div>
      </form>
    </section>}

    {manager ? <section className="panel"><div className="panel-header"><div><h2 className="panel-title">{t("Center transfer activity")}</h2></div></div><div className="transfer-list">{data.requests.length ? data.requests.map((item) => <TransferCard key={item.id} request={item} action={respond} busy={false} readOnly />) : <div className="transfer-empty"><ArrowRightLeft size={17} /><span>{t("No transfer activity yet.")}</span><div className="flex flex-wrap gap-3"><Link href="/classes" className="text-link">{t("Browse classes →")}</Link><Link href="/students" className="text-link">{t("Browse students →")}</Link></div></div>}</div></section>
      : <div className="transfer-columns">
        <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Needs your response")} <span className="count-badge">{incoming.filter((item) => item.status === "PENDING").length}</span></div></div></div><div className="transfer-list">{incoming.filter((item) => item.status === "PENDING").length ? incoming.filter((item) => item.status === "PENDING").map((item) => <TransferCard key={item.id} request={item} action={respond} busy={busyId === item.id} incoming />) : <div className="transfer-empty"><Clock3 size={17} /><span>{t("No requests waiting for you.")}</span></div>}</div></section>
        <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Your pending requests")}</div></div></div><div className="transfer-list">{outgoing.length ? outgoing.map((item) => <TransferCard key={item.id} request={item} action={respond} busy={busyId === item.id} />) : <div className="transfer-empty"><ArrowRightLeft size={17} /><span>{t("No transfer requests waiting for a response.")}</span></div>}</div></section>
      </div>}

    {!manager && history.length > 0 && <section className="panel transfer-history"><div className="panel-header"><div><div className="panel-title">{t("Recent history")}</div></div></div><div className="transfer-list">{history.map((item) => <TransferCard key={item.id} request={item} action={respond} busy={false} compact />)}</div></section>}
  </main>;
}

function TransferCard({ request, action, busy, incoming = false, compact = false, readOnly = false }: { request: Transfer; action: (id: string, action: "accept" | "decline" | "cancel") => Promise<void>; busy: boolean; incoming?: boolean; compact?: boolean; readOnly?: boolean }) {
  const { language, t } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const pending = request.status === "PENDING";
  const learnerName = request.group?.name ?? request.enrolment?.learner.name ?? request.learner?.name ?? t("Class");
  const primaryHref = request.group ? `/classes/${request.group.id}` : request.enrolment?.learner ? `/students/${request.enrolment.learner.id}` : request.learner ? `/students/${request.learner.id}` : null;
  const detail = request.enrolment ? `${request.enrolment.group?.name ?? request.enrolment.subject ?? t("One-to-one")}` : request.group?.subject ?? "";
  return <article className={`transfer-card ${compact ? "compact" : ""}`}>
    <div className="transfer-card-main"><div className="person-avatar">{learnerName.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</div><div className="transfer-copy">{primaryHref ? <Link href={primaryHref} className="text-link"><strong>{learnerName}</strong></Link> : <strong>{learnerName}</strong>}{detail && <span>{request.enrolment?.group ? <Link href={`/classes/${request.enrolment.group.id}`} className="text-link">{detail}</Link> : detail}</span>}<span>{t(incoming ? "From {name}" : "To {name}", { name: incoming ? request.requester.name : request.targetTeacher.name })} · {formatMediumDate(request.createdAt, language, timezone)}</span>{request.message && <p>{request.message}</p>}{request.responseMessage && <p className="transfer-response">{t("Response: {message}", { message: request.responseMessage })}</p>}</div><span className={`transfer-status ${request.status.toLowerCase()}`}>{t(statusLabel[request.status])}</span></div>
    {pending && !readOnly && <div className="transfer-actions">{incoming ? <><Button disabled={busy} onClick={() => void action(request.id, "accept")}><Check size={13} />{t("Accept")}</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => void action(request.id, "decline")}><X size={13} />{t("Decline")}</Button></> : <Button variant="ghost" size="sm" disabled={busy} onClick={() => void action(request.id, "cancel")}><X size={13} />{t("Cancel")}</Button>}</div>}
  </article>;
}
