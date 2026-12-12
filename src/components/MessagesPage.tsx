"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, MessageSquare, Search, Send, Trash2, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

type Contact = { id: string; name: string; email: string | null; relationship: string; isPrimary: boolean; receivesUpdates: boolean };
type Learner = { id: string; name: string; classes: string[]; contacts: Contact[] };
type Recipient = { id: string; learnerId: string; deliveryStatus: string; parentContact: { id: string; name: string; email: string | null } | null };
type Message = {
  id: string; type: string; subject: string; body: string; channel: string; status: string;
  sentAt: string | null; createdAt: string; author: { name: string }; recipients: Recipient[];
};

const messageTypes = ["LEARNING", "ATTENDANCE", "HOMEWORK", "PROGRESS", "FEE", "ANNOUNCEMENT"] as const;
const typeLabel = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

export function MessagesPage({ initialLearner, initialLearners, sessionId, initialType }: { initialLearner?: string; initialLearners?: string[]; sessionId?: string; initialType?: string }) {
  const { t, language } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const { confirm } = useConfirmDialog();
  const [messages, setMessages] = useState<Message[]>([]);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [selectedLearners, setSelectedLearners] = useState<string[]>(
    initialLearners?.length ? initialLearners : initialLearner ? [initialLearner] : [],
  );
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [recipientTouched, setRecipientTouched] = useState(false);
  const [type, setType] = useState(initialType ?? "LEARNING");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [channel, setChannel] = useState<"EMAIL" | "COPY">("EMAIL");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/v1/messages", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load messages.");
      setMessages(result.data.messages ?? []);
      setLearners(result.data.learners ?? []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load messages.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const contactsForSelection = useMemo(() => {
    return learners
      .filter((learner) => selectedLearners.includes(learner.id))
      .flatMap((learner) => learner.contacts.map((contact) => ({ ...contact, learnerId: learner.id, learnerName: learner.name })));
  }, [learners, selectedLearners]);

  const defaultRecipients = useMemo(
    () => contactsForSelection.filter((contact) => contact.receivesUpdates || contact.isPrimary).map((contact) => contact.id),
    [contactsForSelection],
  );
  const effectiveRecipients = recipientTouched ? selectedRecipients : defaultRecipients;

  const filteredLearners = useMemo(
    () => learners.filter((learner) => `${learner.name} ${learner.classes.join(" ")}`.toLowerCase().includes(search.toLowerCase())),
    [learners, search],
  );

  function toggleLearner(id: string) {
    setSelectedLearners((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
    setRecipientTouched(false);
    setSelectedRecipients([]);
  }

  function toggleRecipient(id: string) {
    setRecipientTouched(true);
    setSelectedRecipients(
      effectiveRecipients.includes(id)
        ? effectiveRecipients.filter((item) => item !== id)
        : [...effectiveRecipients, id],
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>, send: boolean) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      if (!selectedLearners.length) throw new Error("Choose at least one student.");
      if (!effectiveRecipients.length) throw new Error("Choose at least one parent contact.");
      const response = await fetch("/api/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type, subject, body, channel, send,
          learnerIds: selectedLearners,
          recipientIds: effectiveRecipients,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save this message.");
      setNotice(send ? t("Message sent.") : t("Draft saved."));
      setSubject(""); setBody(""); setSelectedLearners([]); setSelectedRecipients([]); setRecipientTouched(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this message.");
    } finally {
      setBusy(false);
    }
  }

  async function sendDraft(id: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/messages/${id}`, { method: "PATCH" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not send this draft.");
      setNotice(t("Message sent."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send this draft.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!(await confirm({ description: t("Delete this draft?"), confirmLabel: t("Delete") }))) return;
    const response = await fetch(`/api/v1/messages/${id}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not delete this draft."); else await load();
  }

  async function copy(message: Message) {
    try {
      await navigator.clipboard.writeText(`${message.subject}\n\n${message.body}`);
      setCopiedId(message.id);
      setNotice(t("Message copied. Paste it into your chat app."));
    } catch {
      setError(t("Could not copy this message. Select the text and copy it manually."));
    }
  }

  return <main className="page-content">
    <div className="page-heading">
      <div><h1>{t("Messages")}</h1></div>
      {initialLearner && <Button asChild variant="secondary" className="button-secondary"><Link href={`/students/${initialLearner}`}>{t("Back to student")}</Link></Button>}
    </div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}</div>}
    {sessionId && <div className="transfer-notice" role="status">{t("This update can reference the lesson you just finished.")}</div>}

    <div className="messages-layout">
      <section className="panel">
        <div className="panel-header"><div><div className="panel-title">{t("New message")}</div></div><MessageSquare size={17} color="var(--green)" /></div>
        <form className="message-form" onSubmit={(event) => void submit(event, true)}>
          <div className="form-grid">
            <div className="field"><Label htmlFor="message-type">{t("Update type")}</Label><Select id="message-type" value={type} onChange={(event) => setType(event.target.value)}>{messageTypes.map((value) => <option key={value} value={value}>{t(typeLabel(value))}</option>)}</Select></div>
            <div className="field"><Label htmlFor="message-channel">{t("Channel")}</Label><Select id="message-channel" value={channel} onChange={(event) => setChannel(event.target.value as "EMAIL" | "COPY")}><option value="EMAIL">{t("Email")}</option><option value="COPY">{t("Copy to chat")}</option></Select></div>
            <div className="field full"><Label htmlFor="message-subject">{t("Subject")} *</Label><Input id="message-subject" value={subject} maxLength={160} onChange={(event) => setSubject(event.target.value)} required /></div>
            <div className="field full"><Label htmlFor="message-body">{t("Message")} *</Label><Textarea id="message-body" rows={7} value={body} onChange={(event) => setBody(event.target.value)} required /></div>
          </div>

          <div className="picker-head"><div><strong>{t("Students")}</strong><span className="field-hint">{t("{count} selected", { count: selectedLearners.length })}</span></div><label className="search-field"><Search size={14} /><Input aria-label={t("Search students")} placeholder={t("Search by name or class…")} value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
          <div className="student-picker message-picker">
            {loading ? <p className="empty-copy">{t("Loading students…")}</p> : <>
              {filteredLearners.map((learner) => <label key={learner.id} className={`picker-student ${selectedLearners.includes(learner.id) ? "selected" : ""}`}>
                <Checkbox checked={selectedLearners.includes(learner.id)} onCheckedChange={() => toggleLearner(learner.id)} />
                <span><strong>{learner.name}</strong><small>{learner.classes.join(" · ") || t("No active class")}</small></span>
              </label>)}
              {!filteredLearners.length && <p className="empty-copy">{t("No students match this search.")}</p>}
            </>}
          </div>

          {contactsForSelection.length > 0 && <>
            <div className="picker-head"><div><strong>{t("Parent contacts")}</strong><span className="field-hint">{t("{count} selected", { count: effectiveRecipients.length })}</span></div></div>
            <div className="contact-picker">{contactsForSelection.map((contact) => <label className={`picker-student ${effectiveRecipients.includes(contact.id) ? "selected" : ""}`} key={contact.id}>
              <Checkbox checked={effectiveRecipients.includes(contact.id)} onCheckedChange={() => toggleRecipient(contact.id)} />
              <span><strong>{contact.name} · {contact.learnerName}</strong><small>{contact.relationship}{contact.email ? ` · ${contact.email}` : ""}{!contact.email && channel === "EMAIL" ? ` · ${t("No email")}` : ""}</small></span>
            </label>)}</div>
          </>}
          {selectedLearners.length > 0 && contactsForSelection.length === 0 && <p className="field-hint">{t("These students have no parent contacts yet. Add a contact on the student page first.")}</p>}
                    <div className="form-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={(event) => void submit(event as unknown as FormEvent<HTMLFormElement>, false)}>{t("Save draft")}</Button>
            <Button disabled={busy || !selectedLearners.length || !effectiveRecipients.length}>{busy ? t("Sending…") : channel === "COPY" ? <><Copy size={14} />{t("Copy")}</> : <><Send size={14} />{t("Send")}</>}</Button>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2 className="panel-title">{t("History")}</h2></div><Badge>{messages.length}</Badge></div>
        {loading ? <div className="empty-state"><div className="empty-title">{t("Loading messages…")}</div></div> : error && messages.length === 0 ? <div className="empty-state"><div className="empty-title">{t("Could not load messages")}</div><div className="empty-copy">{t(error)}</div><Button type="button" variant="outline" size="sm" onClick={() => void load()}>{t("Try again")}</Button></div> : messages.length === 0 ? <div className="empty-state"><div className="empty-icon"><MessageSquare size={19} /></div><div className="empty-title">{t("No messages yet")}</div><Button type="button" variant="outline" size="sm" onClick={() => document.getElementById("message-subject")?.focus()}>{t("+ Message")}</Button></div> : <div className="record-panel message-history">
          {messages.map((message) => <article className={`message-card ${message.status.toLowerCase()}`} key={message.id}>
            <div className="message-card-head">
              <div><strong>{message.subject}</strong><span>{t(typeLabel(message.type))} · {t(message.channel.toLowerCase())} · {message.author.name}</span></div>
              <Badge variant={message.status === "FAILED" ? "destructive" : message.status === "DRAFT" ? "secondary" : "default"}>{t(message.status.toLowerCase())}</Badge>
            </div>
            <p>{message.body}</p>
            <div className="message-recipients">{message.recipients.map((recipient) => <Badge variant="secondary" key={recipient.id}>{recipient.parentContact?.name ?? t("Parent")}{recipient.parentContact?.email ? ` · ${recipient.parentContact.email}` : ""} · {t(recipient.deliveryStatus.toLowerCase())}</Badge>)}</div>
            <div className="message-foot">
              <small>{formatDateTime(message.sentAt ?? message.createdAt, language, timezone)}</small>
              <div className="lesson-actions">
                {message.channel === "COPY" && <Button variant="ghost" size="sm" onClick={() => void copy(message)}><Copy size={13} />{copiedId === message.id ? t("Copied") : t("Copy")}</Button>}
                {message.status === "DRAFT" && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void sendDraft(message.id)}><Send size={13} />{t("Send")}</Button>}
                {message.status === "DRAFT" && <Button variant="ghost" size="sm" onClick={() => void remove(message.id)} aria-label={t("Delete draft")}><Trash2 size={13} /></Button>}
              </div>
            </div>
          </article>)}
        </div>}
      </section>
    </div>
  </main>;
}
