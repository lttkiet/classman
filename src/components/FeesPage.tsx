"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Check, MessageSquare, Plus, ReceiptText, RotateCcw, Search, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { DialogShell } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Table } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type FeeStudent = { id: string; name: string; classes: string[]; due: number; moneyCredit: number; lessonCredit: number; balance: number; overdue: boolean };
type Charge = { id: string; description: string; amount: number; dueAt: string | null; status: string; source: string | null; note: string | null; allocations: { amount: number; payment: { id: string; reversedAt: string | null; recordedAt: string } }[] };
type Payment = { id: string; amount: number; method: string; reference: string | null; note: string | null; recordedAt: string; reversedAt: string | null; reversalReason: string | null; recordedBy: { name: string }; allocations: { amount: number; charge: { description: string } }[] };
type Credit = { id: string; kind: string; quantity: number; remaining: number; reason: string; createdAt: string; expiresAt: string | null };
type FeeDetail = {
  id: string; name: string; charges: Charge[]; payments: Payment[]; creditEntries: Credit[];
  enrolments: { id: string; subject: string | null; group: { id: string; name: string } | null; tuitionPlan: { type: string; amount: number; credits: number | null; periodType: string | null } | null }[];
};

const money = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
const paid = (charge: Charge) => charge.allocations.filter((allocation) => !allocation.payment.reversedAt).reduce((sum, allocation) => sum + allocation.amount, 0);

export function FeesPage({ initialStudent }: { initialStudent?: string }) {
  const { t } = useLanguage();
  const [students, setStudents] = useState<FeeStudent[]>([]);
  const [selected, setSelected] = useState(initialStudent ?? "");
  const [detail, setDetail] = useState<FeeDetail | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [showCharge, setShowCharge] = useState(false);
  const [allocations, setAllocations] = useState<Record<string, boolean>>({});

  const loadStudents = useCallback(async () => {
    const response = await fetch("/api/v1/fees", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not load fees."); return; }
    setStudents(result.data);
    if (!selected && result.data[0]) setSelected(result.data[0].id);
  }, [selected]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) return;
    const response = await fetch(`/api/v1/fees/${id}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not load this student's fees."); setDetail(null); return; }
    setDetail(result.data);
  }, []);

  useEffect(() => { void Promise.resolve().then(loadStudents); }, [loadStudents]);
  useEffect(() => { void Promise.resolve().then(() => loadDetail(selected)); }, [selected, loadDetail]);

  async function reload() {
    await loadStudents();
    await loadDetail(selected);
  }

  const filtered = useMemo(() => students.filter((student) => `${student.name} ${student.classes.join(" ")}`.toLowerCase().includes(search.toLowerCase())), [students, search]);
  const summary = useMemo(() => {
    if (!detail) return { due: 0, moneyCredit: 0, lessonCredit: 0, balance: 0 };
    const due = detail.charges.filter((charge) => charge.status !== "CANCELLED").reduce((sum, charge) => sum + Math.max(0, charge.amount - paid(charge)), 0);
    const moneyCredit = detail.creditEntries.filter((credit) => credit.kind === "MONEY").reduce((sum, credit) => sum + credit.remaining, 0);
    const lessonCredit = detail.creditEntries.filter((credit) => credit.kind === "LESSON").reduce((sum, credit) => sum + credit.remaining, 0);
    return { due, moneyCredit, lessonCredit, balance: due - Math.max(0, moneyCredit) };
  }, [detail]);

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(event.currentTarget);
      const amount = Number(form.get("amount"));
      const selectedCharges = detail.charges.filter((charge) => allocations[charge.id] && charge.status !== "CANCELLED");
      let remaining = amount;
      const allocationRows = selectedCharges.map((charge) => {
        const due = Math.max(0, charge.amount - paid(charge));
        const allocate = Math.min(due, remaining);
        remaining -= allocate;
        return { chargeId: charge.id, amount: allocate };
      }).filter((row) => row.amount > 0);
      const response = await fetch("/api/v1/payments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnerId: detail.id, amount, method: form.get("method"), reference: form.get("reference") || null, note: form.get("note") || null,
          allocations: allocationRows,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not record payment.");
      setShowPayment(false); setAllocations({}); setNotice(t("Payment recorded. Unallocated money becomes a student credit.")); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not record payment."); }
    finally { setBusy(false); }
  }

  async function submitCharge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const form = new FormData(event.currentTarget);
      const response = await fetch("/api/v1/charges", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnerId: detail.id, description: form.get("description"), amount: Number(form.get("amount")),
          dueAt: form.get("dueAt") ? new Date(`${String(form.get("dueAt"))}T00:00:00+07:00`).toISOString() : null, note: form.get("note") || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not add charge.");
      setShowCharge(false); setNotice(t("Charge added.")); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add charge."); }
    finally { setBusy(false); }
  }

  async function cancelCharge(id: string) {
    const reason = window.prompt(t("Why is this charge being cancelled? The original charge stays in history."));
    if (!reason) return;
    const response = await fetch(`/api/v1/charges/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not cancel this charge."); else { setNotice(t("Charge cancelled with a reason.")); await reload(); }
  }

  async function reversePayment(id: string) {
    const reason = window.prompt(t("Why is this payment being reversed?"));
    if (!reason) return;
    const response = await fetch(`/api/v1/payments/${id}/reverse`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not reverse this payment."); else { setNotice(t("Payment reversed. The original entry remains in history.")); await reload(); }
  }

  return <main className="page-content">
    <div className="page-heading"><div><div className="eyebrow">{t("Money, clearly")}</div><h1>{t("Fees")}</h1><p>{t("Charges, payments, and credits for each student. Balances are never shared between siblings.")}</p></div>{detail && <div className="lesson-actions"><Button asChild variant="secondary" className="button-secondary"><Link href={`/messages?learner=${detail.id}&type=FEE`}><MessageSquare size={14} />{t("Send fee notice")}</Link></Button><Button onClick={() => setShowPayment(true)}><ReceiptText size={14} />{t("Record payment")}</Button></div>}</div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    <div className="fee-layout">
      <section className="panel">
        <div className="panel-header"><div><div className="panel-title">{t("Students")}</div><p className="panel-subtitle">{t("Outstanding balances and overdue accounts.")}</p></div></div>
        <div style={{ padding: "0 16px 12px" }}><label className="search-field"><Search size={14} /><Input aria-label={t("Search students")} placeholder={t("Search by name or class…")} value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        <div className="fee-student-list">{filtered.map((student) => <Button key={student.id} variant={selected === student.id ? "default" : "ghost"} size="sm" onClick={() => setSelected(student.id)}>
          <div className="person-avatar">{student.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</div>
          <div><strong>{student.name}</strong><span>{student.classes.join(" · ") || t("No class")}</span></div>
          <div className="fee-student-balance"><strong>{money(student.balance)}</strong>{student.overdue && <Badge variant="destructive">{t("Overdue")}</Badge>}</div>
        </Button>)}{!filtered.length && <p className="empty-copy" style={{ padding: 18 }}>{t("No students match this search.")}</p>}</div>
      </section>

      <section className="panel fee-detail">
        {!detail ? <div className="empty-state"><div className="empty-title">{t("Choose a student")}</div><div className="empty-copy">{t("Select a student to see their charges, payments, and credits.")}</div></div> : <>
          <div className="panel-header"><div><div className="panel-title">{detail.name}</div><p className="panel-subtitle">{detail.enrolments.map((enrolment) => enrolment.group?.name ?? enrolment.subject ?? t("One-to-one")).join(" · ") || t("No active enrolment")}</p></div><div className="lesson-actions"><Button variant="ghost" size="sm" onClick={() => setShowCharge(true)}><Plus size={13} />{t("Add charge")}</Button></div></div>
          <div className="fee-summary"><div><span>{t("Outstanding")}</span><strong>{money(summary.balance)}</strong></div><div><span>{t("Charges due")}</span><strong>{money(summary.due)}</strong></div><div><span>{t("Money credit")}</span><strong>{money(summary.moneyCredit)}</strong></div><div><span>{t("Lesson credits")}</span><strong>{summary.lessonCredit}</strong></div></div>
          <div className="fee-sections">
            <div>
              <div className="fee-section-title">{t("Charges")}</div>
              {detail.charges.length > 0 ? <div className="table-wrap"><Table className="data-table"><thead><tr><th>{t("Description")}</th><th>{t("Amount")}</th><th>{t("Due")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{detail.charges.map((charge) => <tr key={charge.id}><td>{charge.description}{charge.note && <div className="person-sub">{charge.note}</div>}</td><td>{money(charge.amount)}<div className="person-sub">{t("Paid")}: {money(paid(charge))}</div></td><td>{charge.dueAt ? date(charge.dueAt) : t("No due date")}</td><td><Badge variant={charge.status === "CANCELLED" ? "secondary" : charge.status === "PAID" ? "default" : "destructive"}>{t(charge.status.toLowerCase())}</Badge></td><td>{charge.status !== "CANCELLED" && charge.status !== "PAID" && <Button variant="ghost" size="sm" onClick={() => void cancelCharge(charge.id)} aria-label={t("Cancel charge")}><X size={13} /></Button>}</td></tr>)}</tbody></Table></div> : <div className="record-panel"><p className="empty-copy">{t("No charges yet. Add a charge to start tracking fees.")}</p></div>}
            </div>
            <div>
              <div className="fee-section-title">{t("Payment history")}</div>
              <div className="record-panel">{detail.payments.map((payment) => <div className={`record-line ${payment.reversedAt ? "muted" : ""}`} key={payment.id}><ReceiptText size={14} /><div><strong>{money(payment.amount)} · {t(payment.method.replaceAll("_", " ").toLowerCase())}</strong><span>{date(payment.recordedAt)} · {payment.recordedBy.name}{payment.reference ? ` · ${payment.reference}` : ""}</span>{payment.allocations.length > 0 && <small>{payment.allocations.map((allocation) => `${allocation.charge.description} ${money(allocation.amount)}`).join(" · ")}</small>}{payment.reversedAt && <small>{t("Reversed")}: {payment.reversalReason}</small>}</div>{!payment.reversedAt && <Button variant="ghost" size="sm" onClick={() => void reversePayment(payment.id)} title={t("Reverse payment")} aria-label={t("Reverse payment")}><RotateCcw size={13} /></Button>}</div>)}{!detail.payments.length && <p className="empty-copy">{t("No payments recorded yet.")}</p>}</div>
            </div>
            <div>
              <div className="fee-section-title">{t("Credit history")}</div>
              <div className="record-panel">{detail.creditEntries.map((credit) => <div className="record-line" key={credit.id}><ReceiptText size={14} /><div><strong>{t(credit.kind === "LESSON" ? "Lesson credit" : "Money credit")} · {credit.remaining}</strong><span>{credit.reason}</span><small>{date(credit.createdAt)}{credit.expiresAt ? ` · ${t("Expires {date}", { date: date(credit.expiresAt) })}` : ""}</small></div></div>)}{!detail.creditEntries.length && <p className="empty-copy">{t("No credits yet.")}</p>}</div>
            </div>
          </div>
        </>}
      </section>
    </div>

    {showPayment && detail && <DialogShell labelledBy="payment-heading" onClose={() => setShowPayment(false)}><header className="modal-head"><div><h2 id="payment-heading">{t("Record payment")}</h2><p>{t("Allocate to charges, or leave a remainder as a student credit.")}</p></div><Button variant="ghost" size="sm" onClick={() => setShowPayment(false)} aria-label={t("Close")}><X size={17} /></Button></header><form className="modal-body" onSubmit={(event) => void submitPayment(event)}>
      <div className="form-grid"><div className="field"><Label htmlFor="payment-amount">{t("Amount")} *</Label><Input id="payment-amount" name="amount" type="number" min="1" required /></div><div className="field"><Label htmlFor="payment-method">{t("Method")} *</Label><Select id="payment-method" name="method"><option value="CASH">{t("Cash")}</option><option value="BANK_TRANSFER">{t("Bank transfer")}</option><option value="OTHER">{t("Other")}</option></Select></div><div className="field"><Label htmlFor="payment-reference">{t("Reference")}</Label><Input id="payment-reference" name="reference" /></div><div className="field"><Label htmlFor="payment-note">{t("Note")}</Label><Input id="payment-note" name="note" /></div></div>
      <div className="fee-section-title" style={{ marginTop: 18 }}>{t("Allocate to charges")}</div>
      {detail.charges.filter((charge) => charge.status !== "CANCELLED" && paid(charge) < charge.amount).length === 0 && <p className="field-hint">{t("No outstanding charges to allocate. Any unallocated amount becomes a student credit.")}</p>}
      {detail.charges.filter((charge) => charge.status !== "CANCELLED" && paid(charge) < charge.amount).map((charge) => <label className="check-line allocation-line" key={charge.id}><Checkbox checked={Boolean(allocations[charge.id])} onCheckedChange={(checked) => setAllocations({ ...allocations, [charge.id]: checked })} /><span><strong>{charge.description}</strong><small>{t("{amount} outstanding", { amount: money(charge.amount - paid(charge)) })}</small></span></label>)}
      <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setShowPayment(false)}>{t("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? t("Saving…") : t("Record payment")}</Button></div>
    </form></DialogShell>}

    {showCharge && detail && <DialogShell labelledBy="charge-heading" onClose={() => setShowCharge(false)}><header className="modal-head"><div><h2 id="charge-heading">{t("Add a charge")}</h2><p>{t("Use a clear description so the parent notice explains itself.")}</p></div><Button variant="ghost" size="sm" onClick={() => setShowCharge(false)} aria-label={t("Close")}><X size={17} /></Button></header><form className="modal-body" onSubmit={(event) => void submitCharge(event)}><div className="form-grid"><div className="field full"><Label htmlFor="charge-description">{t("Description")} *</Label><Input id="charge-description" name="description" required /></div><div className="field"><Label htmlFor="charge-amount">{t("Amount")} *</Label><Input id="charge-amount" name="amount" type="number" min="1" required /></div><div className="field"><Label htmlFor="charge-due">{t("Due date")}</Label><Input id="charge-due" name="dueAt" type="date" /></div><div className="field full"><Label htmlFor="charge-note">{t("Note")}</Label><Input id="charge-note" name="note" /></div></div><div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setShowCharge(false)}>{t("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? t("Saving…") : t("Add charge")}</Button></div></form></DialogShell>}
  </main>;
}
