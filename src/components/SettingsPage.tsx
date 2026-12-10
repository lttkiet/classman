"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Check, Copy, Mail, RefreshCw, Settings2, ShieldCheck, Trash2, UserPlus, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

type Membership = { id: string; role: string; user: { id: string; name: string; email: string } };
type Invitation = {
  id: string; email: string; role: string; invitedBy: string; createdAt: string; expiresAt: string;
  lastSentAt: string | null; status: string;
};

const date = (value: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
const initials = (name: string) => name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();

export function SettingsPage({ role }: { role: string }) {
  const { t } = useLanguage();
  const { confirm } = useConfirmDialog();
  const manager = role === "OWNER" || role === "MANAGER";
  const [members, setMembers] = useState<Membership[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [name, setName] = useState("");
  const [mode, setMode] = useState("SOLO");
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh");
  const [currency, setCurrency] = useState("VND");
  const [locale, setLocale] = useState("en");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("TEACHER");
  const [inviteUrl, setInviteUrl] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [settingsResponse, teamResponse, inviteResponse] = await Promise.all([
        fetch("/api/v1/settings", { cache: "no-store" }),
        fetch("/api/v1/team", { cache: "no-store" }),
        fetch("/api/v1/invitations/manage", { cache: "no-store" }),
      ]);
      const settings = await settingsResponse.json();
      if (!settingsResponse.ok) throw new Error(settings.error ?? "Could not load workspace settings.");
      setName(settings.data.center.name);
      setMode(settings.data.center.mode);
      setTimezone(settings.data.center.timezone);
      setCurrency(settings.data.center.currency);
      setLocale(settings.data.center.locale);
      if (teamResponse.ok) setMembers((await teamResponse.json()).data ?? []);
      if (inviteResponse.ok) setInvitations((await inviteResponse.json()).data ?? []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load workspace settings.");
    }
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function saveCenter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, mode, timezone, currency, locale }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save workspace settings.");
      setNotice(t("Workspace settings saved."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save workspace settings.");
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice(""); setInviteUrl("");
    try {
      const response = await fetch("/api/v1/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role: inviteRole }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create this invitation.");
      setInviteUrl(result.data.inviteUrl);
      setNotice(result.data.emailSent ? t("Invitation sent to {email}.", { email }) : t("Invitation created. Email delivery failed, so copy the link instead."));
      setEmail("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function resend(id: string) {
    setBusy(true); setError(""); setNotice(""); setInviteUrl("");
    try {
      const response = await fetch(`/api/v1/invitations/manage/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not resend this invitation.");
      setInviteUrl(result.data.inviteUrl);
      setNotice(result.data.emailSent ? t("Invitation resent.") : t("Invitation link refreshed. Copy the link instead."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not resend this invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/invitations/manage/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not revoke this invitation.");
      setNotice(t("Invitation revoked."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke this invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(userId: string, nextRole: string) {
    const response = await fetch(`/api/v1/team/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not update this role."); else { setNotice(t("Team role updated.")); await load(); }
  }

  async function removeMember(userId: string, memberName: string) {
    if (!(await confirm({ description: t("Remove {name} from the centre?", { name: memberName }), confirmLabel: t("Remove") }))) return;
    const response = await fetch(`/api/v1/team/${userId}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not remove this team member."); else { setNotice(t("Team member removed.")); await load(); }
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice(t("Invitation link copied."));
    } catch {
      setError(t("Could not copy the link. Select it and copy manually."));
    }
  }

  return <main className="page-content">
    <div className="page-heading"><div><div className="eyebrow">{t("Workspace")}</div><h1>{t("Settings")}</h1><p>{t("Centre details, team roles, and invitations. A solo workspace can grow into a team without moving data.")}</p></div><Settings2 size={20} color="var(--green)" /></div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")} aria-label={t("Dismiss error")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}{inviteUrl && <Button variant="ghost" size="sm" onClick={() => void copyInvite()}><Copy size={12} />{t("Copy link")}</Button>}</div>}
    {inviteUrl && <div className="panel invite-link"><code>{inviteUrl}</code></div>}

    <div className="settings-layout">
      <section className="panel">
        <div className="panel-header"><div><div className="panel-title">{t("Centre details")}</div><p className="panel-subtitle">{t("These details appear across schedules, fees, and messages.")}</p></div></div>
        <form className="message-form" onSubmit={(event) => void saveCenter(event)}>
          <div className="form-grid">
            <div className="field full"><Label htmlFor="center-name">{t("Centre name")} *</Label><Input id="center-name" value={name} onChange={(event) => setName(event.target.value)} required disabled={!manager} /></div>
            <div className="field"><Label htmlFor="center-mode">{t("Operating mode")}</Label><Select id="center-mode" value={mode} onChange={(event) => setMode(event.target.value)} disabled={!manager}><option value="SOLO">{t("Solo teacher")}</option><option value="TEAM">{t("Teaching team")}</option><option value="MANAGED">{t("Managed centre")}</option></Select></div>
            <div className="field"><Label htmlFor="center-timezone">{t("Timezone")}</Label><Input id="center-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} disabled={!manager} /></div>
            <div className="field"><Label htmlFor="center-currency">{t("Currency")}</Label><Input id="center-currency" value={currency} maxLength={3} onChange={(event) => setCurrency(event.target.value.toUpperCase())} disabled={!manager} /></div>
            <div className="field"><Label htmlFor="center-locale">{t("Language")}</Label><Select id="center-locale" value={locale} onChange={(event) => setLocale(event.target.value)} disabled={!manager}><option value="en">{t("English")}</option><option value="vi">{t("Vietnamese")}</option></Select></div>
          </div>
          {manager && <div className="form-actions"><Button disabled={busy}>{busy ? t("Saving…") : t("Save settings")}</Button></div>}
        </form>
      </section>

      <section className="panel">
        <div className="panel-header"><div><div className="panel-title">{t("Team")}</div><p className="panel-subtitle">{t("Owners and managers see all records. Teachers see their own students and classes.")}</p></div><Badge>{t(members.length === 1 ? "{count} member" : "{count} members", { count: members.length })}</Badge></div>
        <div className="record-panel">
          {members.map((member) => <div className="team-row" key={member.id} style={{ paddingLeft: 18, paddingRight: 18 }}>
            <div className="profile-avatar">{initials(member.user.name)}</div>
            <div className="team-info"><strong>{member.user.name}</strong><span>{member.user.email}</span></div>
            {member.role === "OWNER" ? <Badge>{t("Owner")}</Badge> : manager ? <>
              <Select aria-label={t("Role for {name}", { name: member.user.name })} value={member.role} onChange={(event) => void changeRole(member.user.id, event.target.value)}><option value="MANAGER">{t("Manager")}</option><option value="TEACHER">{t("Teacher")}</option></Select>
              <Button variant="ghost" size="sm" aria-label={t("Remove {name}", { name: member.user.name })} onClick={() => void removeMember(member.user.id, member.user.name)}><Trash2 size={13} /></Button>
            </> : <Badge variant="secondary">{t(member.role.toLowerCase())}</Badge>}
          </div>)}
        </div>
        {!manager && <p className="field-hint" style={{ padding: "0 18px 16px" }}>{t("Only managers can change roles or invite colleagues.")}</p>}
      </section>

      {manager && <>
        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Invite a colleague")}</div><p className="panel-subtitle">{t("The link expires in seven days. If email fails, copy the link and send it directly.")}</p></div><UserPlus size={17} color="var(--green)" /></div>
          <form className="message-form" onSubmit={(event) => void invite(event)}>
            <div className="form-grid">
              <div className="field"><Label htmlFor="invite-email">{t("Email address")} *</Label><Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder={t("colleague@example.com")} /></div>
              <div className="field"><Label htmlFor="invite-role">{t("Role")}</Label><Select id="invite-role" value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}><option value="TEACHER">{t("Teacher")}</option><option value="MANAGER">{t("Manager")}</option></Select></div>
            </div>
            <div className="form-actions"><Button className="button-primary" disabled={busy}><Mail size={14} />{busy ? t("Sending…") : t("Create invitation")}</Button></div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-header"><div><div className="panel-title">{t("Invitations")}</div><p className="panel-subtitle">{t("Resend a fresh link or revoke access before it is accepted.")}</p></div><Badge>{invitations.filter((item) => item.status === "PENDING").length} {t("pending")}</Badge></div>
          <div className="record-panel">
            {invitations.map((invitation) => <div className="invite-row" key={invitation.id}>
              <div className="team-info"><strong>{invitation.email}</strong><span>{t(invitation.role.toLowerCase())} · {t("Invited by {name}", { name: invitation.invitedBy })} · {date(invitation.createdAt)}</span></div>
              <Badge variant={invitation.status === "PENDING" ? "default" : invitation.status === "ACCEPTED" ? "secondary" : "destructive"}>{t(invitation.status.toLowerCase())}</Badge>
              {invitation.status !== "ACCEPTED" && invitation.status !== "REVOKED" && <div className="lesson-actions"><Button variant="ghost" size="sm" disabled={busy} onClick={() => void resend(invitation.id)}><RefreshCw size={13} />{t("Resend")}</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => void revoke(invitation.id)}><X size={13} />{t("Revoke")}</Button></div>}
            </div>)}
            {!invitations.length && <p className="empty-copy" style={{ padding: 18 }}>{t("No invitations yet.")}</p>}
          </div>
        </section>
      </>}

      <section className="panel settings-card">
        <ShieldCheck size={19} color="var(--green)" />
        <h3>{t("How access works")}</h3>
        <p>{t("Every teacher fully manages their own classes and students. Managers can act across the centre. A teacher keeps the records they authored after a handoff, but loses access to current contacts and profiles.")}</p>
        <p>{t("The operating mode is derived from the roles in your workspace, so adding a manager later does not require migration.")}</p>
      </section>
    </div>
  </main>;
}
