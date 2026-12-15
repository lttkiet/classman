"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Download, Check, Copy, Mail, Pencil, RefreshCw, Search, Settings2, Trash2, UserPlus, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { formatMediumDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogShell } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

type Membership = { id: string; role: string; user: { id: string; name: string; email: string; emailVerified?: boolean } };
type Invitation = {
  id: string; email: string; role: string; invitedBy: string; createdAt: string; expiresAt: string;
  lastSentAt: string | null; status: string;
};

const initials = (name: string) => name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();

export function SettingsPage({ role }: { role: string }) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { timezone: workspaceTimezone } = useWorkspaceFormat();
  const { confirm } = useConfirmDialog();
  const owner = role === "OWNER";
  const manager = owner || role === "MANAGER";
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editingCenter, setEditingCenter] = useState(false);
  const [editingPasswordPolicy, setEditingPasswordPolicy] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPassword, setExportPassword] = useState("");
  const [exportError, setExportError] = useState("");
  const [passwordMinLength, setPasswordMinLength] = useState(8);
  const [passwordRequireUppercase, setPasswordRequireUppercase] = useState(false);
  const [passwordRequireLowercase, setPasswordRequireLowercase] = useState(false);
  const [passwordRequireNumber, setPasswordRequireNumber] = useState(false);
  const [passwordRequireSpecial, setPasswordRequireSpecial] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberRoleFilter, setMemberRoleFilter] = useState("ALL");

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
      setPasswordMinLength(settings.data.center.passwordMinLength ?? 8);
      setPasswordRequireUppercase(Boolean(settings.data.center.passwordRequireUppercase));
      setPasswordRequireLowercase(Boolean(settings.data.center.passwordRequireLowercase));
      setPasswordRequireNumber(Boolean(settings.data.center.passwordRequireNumber));
      setPasswordRequireSpecial(Boolean(settings.data.center.passwordRequireSpecial));
      if (teamResponse.ok) setMembers((await teamResponse.json()).data ?? []);
      if (inviteResponse.ok) setInvitations((await inviteResponse.json()).data ?? []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load workspace settings.");
    } finally {
      setLoading(false);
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
      setEditingCenter(false);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save workspace settings.");
    } finally {
      setBusy(false);
    }
  }

  async function savePasswordPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passwordMinLength: Number(passwordMinLength),
          passwordRequireUppercase,
          passwordRequireLowercase,
          passwordRequireNumber,
          passwordRequireSpecial,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save password requirements.");
      setNotice(t("Password requirements saved."));
      setEditingPasswordPolicy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save password requirements.");
    } finally {
      setBusy(false);
    }
  }

  async function exportWorkspaceData(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setExportError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/settings/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: exportPassword }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error ?? "Could not export workspace data.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "classman-workspace-export.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportPassword("");
      setExporting(false);
      setNotice(t("Workspace data exported."));
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : "Could not export workspace data.");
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
      setInviting(false);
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
    <div className="page-heading"><div><div className="eyebrow">{t("Workspace")}</div><h1>{t("Center settings")}</h1></div><Settings2 size={20} color="var(--green)" /></div>
    {error && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")} aria-label={t("Dismiss error")}><X size={13} /></Button></div>}
    {notice && <div className="transfer-notice" role="status"><Check size={14} />{t(notice)}{inviteUrl && <Button variant="ghost" size="sm" onClick={() => void copyInvite()}><Copy size={12} />{t("Copy link")}</Button>}</div>}
    {inviteUrl && <div className="panel invite-link"><code>{inviteUrl}</code></div>}

    {loading ? <div className="panel empty-state"><div className="empty-title">{t("Loading settings…")}</div></div> : <div className="settings-layout">
      <section className="panel">
        <div className="panel-header">
          <div><div className="panel-title">{t("Center details")}</div></div>
          {manager && <Button variant="outline" size="sm" className="shrink-0 whitespace-nowrap" onClick={() => setEditingCenter(true)}><Pencil size={13} />{t("Edit")}</Button>}
        </div>
        <div className="record-panel">
          <div className="invite-row">
            <div className="team-info"><strong>{t("Center name")}</strong><span>{name || "—"}</span></div>
          </div>
          <div className="invite-row">
            <div className="team-info">
              <strong>{t("Operating mode")}</strong>
              <span>{mode === "SOLO" ? t("Solo teacher") : mode === "TEAM" ? t("Teaching team") : t("Managed center")}</span>
            </div>
          </div>
          <div className="invite-row">
            <div className="team-info"><strong>{t("Timezone")}</strong><span>{timezone || "—"}</span></div>
          </div>
          <div className="invite-row">
            <div className="team-info"><strong>{t("Currency")}</strong><span>{currency || "—"}</span></div>
          </div>
          <div className="invite-row">
            <div className="team-info"><strong>{t("Language")}</strong><span>{locale === "vi" ? t("Vietnamese") : t("English")}</span></div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><div className="panel-title">{t("Team")}</div></div><Badge>{t(members.length === 1 ? "{count} member" : "{count} members", { count: members.length })}</Badge></div>
        <div className="section-toolbar" style={{ padding: "0 18px 12px" }}>
          <label className="search-field"><Search size={14} /><Input aria-label={t("Search team members")} placeholder={t("Search members…")} value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} /></label>
          <Select aria-label={t("Filter by role")} value={memberRoleFilter} onChange={(event) => setMemberRoleFilter(event.target.value)} className="w-[150px]">
            <option value="ALL">{t("All roles")}</option>
            <option value="OWNER">{t("Owner")}</option>
            <option value="MANAGER">{t("Manager")}</option>
            <option value="TEACHER">{t("Teacher")}</option>
          </Select>
        </div>
        <div className="record-panel">
          {members.filter((member) => {
            if (memberRoleFilter !== "ALL" && member.role !== memberRoleFilter) return false;
            if (!memberSearch.trim()) return true;
            const query = memberSearch.toLowerCase();
            return member.user.name.toLowerCase().includes(query) || member.user.email.toLowerCase().includes(query);
          }).map((member) => <div className="team-row" key={member.id} style={{ paddingLeft: 18, paddingRight: 18 }}>
            <div className="profile-avatar">{initials(member.user.name)}</div>
            <div className="team-info"><div className="flex flex-wrap items-center gap-2"><strong>{member.user.name}</strong>{member.user.emailVerified !== undefined && <Badge variant={member.user.emailVerified ? "secondary" : "destructive"}>{t(member.user.emailVerified ? "Verified" : "Unverified")}</Badge>}</div><span>{member.user.email}</span></div>
            {member.role === "OWNER" ? <Badge>{t("Owner")}</Badge> : manager ? <>
              <Select aria-label={t("Role for {name}", { name: member.user.name })} value={member.role} onChange={(event) => void changeRole(member.user.id, event.target.value)}><option value="MANAGER">{t("Manager")}</option><option value="TEACHER">{t("Teacher")}</option></Select>
              <Button variant="ghost" size="sm" aria-label={t("Remove {name}", { name: member.user.name })} onClick={() => void removeMember(member.user.id, member.user.name)}><Trash2 size={13} /></Button>
            </> : <Badge variant="secondary">{t(member.role.toLowerCase())}</Badge>}
          </div>)}
        </div>
              </section>

      {manager && <>
        <section className="panel">
          <div className="panel-header">
            <div><div className="panel-title">{t("Invitations")}</div></div>
            <div className="flex items-center gap-2 shrink-0">
              <Badge className="whitespace-nowrap">{invitations.filter((item) => item.status === "PENDING").length} {t("pending")}</Badge>
              <Button variant="outline" size="sm" className="whitespace-nowrap" onClick={() => setInviting(true)}><UserPlus size={13} />{t("Invite")}</Button>
            </div>
          </div>
          <div className="record-panel">
            {invitations.map((invitation) => <div className="invite-row" key={invitation.id}>
              <div className="team-info"><strong>{invitation.email}</strong><span>{t(invitation.role.toLowerCase())} · {t("Invited by {name}", { name: invitation.invitedBy })} · {formatMediumDate(invitation.createdAt, language, workspaceTimezone)}</span></div>
              <Badge variant={invitation.status === "PENDING" ? "default" : invitation.status === "ACCEPTED" ? "secondary" : "destructive"}>{t(invitation.status.toLowerCase())}</Badge>
              {invitation.status !== "ACCEPTED" && invitation.status !== "REVOKED" && <div className="lesson-actions"><Button variant="ghost" size="sm" disabled={busy} onClick={() => void resend(invitation.id)}><RefreshCw size={13} />{t("Resend")}</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => void revoke(invitation.id)}><X size={13} />{t("Revoke")}</Button></div>}
            </div>)}
            {!invitations.length && <p className="empty-copy" style={{ padding: 18 }}>{t("No invitations yet")}</p>}
          </div>
        </section>
      </>}

      <section className="panel">
        <div className="panel-header">
          <div><div className="panel-title">{t("Password requirements")}</div></div>
          {owner && <Button variant="outline" size="sm" className="shrink-0 whitespace-nowrap" onClick={() => setEditingPasswordPolicy(true)}><Pencil size={13} />{t("Edit")}</Button>}
        </div>
        <div className="record-panel">
          <div className="invite-row">
            <div className="team-info"><strong>{t("Minimum length")}</strong><span>{t("{min} characters", { min: passwordMinLength })}</span></div>
          </div>
          <div className="invite-row">
            <div className="team-info">
              <strong>{t("Character rules")}</strong>
              <span>
                {[
                  passwordRequireUppercase ? t("Uppercase (A-Z)") : null,
                  passwordRequireLowercase ? t("Lowercase (a-z)") : null,
                  passwordRequireNumber ? t("Number (0-9)") : null,
                  passwordRequireSpecial ? t("Special character") : null,
                ].filter(Boolean).join(", ") || t("No extra character rules")}
              </span>
            </div>
          </div>
        </div>
        {!owner && <p className="field-hint" style={{ padding: "0 18px 16px" }}>{t("Only the center owner can change password requirements.")}</p>}
      </section>

      <section className="panel settings-card" style={{ borderColor: "hsl(var(--destructive) / 0.35)" }}>
        <h3 className="panel-title m-0 mb-2" style={{ color: "hsl(var(--destructive))" }}>{t("Danger zone")}</h3>
                <div className="form-actions">
          {manager && <Button type="button" variant="outline" size="sm" onClick={() => { setExportPassword(""); setExportError(""); setExporting(true); }}><Download size={13} />{t("Export")}</Button>}
          <Button asChild variant="outline" size="sm"><Link href="/account">{t("Account")}</Link></Button>
        </div>
      </section>
    </div>}

    {editingCenter && manager && (
      <DialogShell labelledBy="center-settings-modal-title" description={t("These details appear across schedules, fees, and messages.")} onClose={() => setEditingCenter(false)}>
        <div className="modal-head">
          <div>
            <h2 id="center-settings-modal-title" className="panel-title">{t("Center details")}</h2>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setEditingCenter(false)}><X size={16} /></Button>
        </div>
        <form className="message-form" onSubmit={(event) => void saveCenter(event)}>
          <div className="form-grid">
            <div className="field full"><Label htmlFor="center-name">{t("Center name")} *</Label><Input id="center-name" value={name} onChange={(event) => setName(event.target.value)} required /></div>
            <div className="field"><Label htmlFor="center-mode">{t("Operating mode")}</Label><Select id="center-mode" value={mode} onChange={(event) => setMode(event.target.value)}><option value="SOLO">{t("Solo teacher")}</option><option value="TEAM">{t("Teaching team")}</option><option value="MANAGED">{t("Managed center")}</option></Select><p className="field-hint">{t("Teachers manage their own classes and students; managers act across the center. Operating mode adapts as roles change without migration.")}</p></div>
            <div className="field"><Label htmlFor="center-timezone">{t("Timezone")}</Label><Input id="center-timezone" value={timezone} maxLength={80} required placeholder="Asia/Ho_Chi_Minh" aria-describedby="center-timezone-hint" onChange={(event) => setTimezone(event.target.value)} /><p id="center-timezone-hint" className="field-hint">{t("Use an IANA timezone name, for example Asia/Ho_Chi_Minh.")}</p></div>
            <div className="field"><Label htmlFor="center-currency">{t("Currency")}</Label><Input id="center-currency" type="text" inputMode="text" autoCapitalize="characters" value={currency} maxLength={3} required pattern="[A-Za-z]{3}" placeholder="VND" aria-describedby="center-currency-hint" onChange={(event) => setCurrency(event.target.value.toUpperCase())} /><p id="center-currency-hint" className="field-hint">{t("Enter a 3-letter currency code, such as VND or USD.")}</p></div>
            <div className="field"><Label htmlFor="center-locale">{t("Language")}</Label><Select id="center-locale" value={locale} onChange={(event) => setLocale(event.target.value)}><option value="en">{t("English")}</option><option value="vi">{t("Vietnamese")}</option></Select></div>
          </div>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setEditingCenter(false)}>{t("Cancel")}</Button>
            <Button type="submit" loading={busy}>{busy ? t("Saving…") : t("Save")}</Button>
          </div>
        </form>
      </DialogShell>
    )}

    {editingPasswordPolicy && owner && (
      <DialogShell labelledBy="password-policy-modal-title" description={t("Set the minimum strength required when staff create or change passwords.")} onClose={() => setEditingPasswordPolicy(false)}>
        <div className="modal-head">
          <div>
            <h2 id="password-policy-modal-title" className="panel-title">{t("Password requirements")}</h2>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setEditingPasswordPolicy(false)}><X size={16} /></Button>
        </div>
        <form className="message-form" onSubmit={(event) => void savePasswordPolicy(event)}>
          <div className="grid gap-3">
            <div className="field">
              <Label htmlFor="password-min-length">{t("Minimum length")}</Label>
              <Input
                id="password-min-length"
                type="number"
                min={6}
                max={128}
                value={passwordMinLength}
                onChange={(event) => setPasswordMinLength(Math.min(128, Math.max(6, Number(event.target.value) || 6)))}
                required
              />
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={passwordRequireUppercase} onCheckedChange={(checked) => setPasswordRequireUppercase(checked)} />
              <span>{t("Require uppercase letter (A-Z)")}</span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={passwordRequireLowercase} onCheckedChange={(checked) => setPasswordRequireLowercase(checked)} />
              <span>{t("Require lowercase letter (a-z)")}</span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={passwordRequireNumber} onCheckedChange={(checked) => setPasswordRequireNumber(checked)} />
              <span>{t("Require number (0-9)")}</span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={passwordRequireSpecial} onCheckedChange={(checked) => setPasswordRequireSpecial(checked)} />
              <span>{t("Require special character")}</span>
            </label>
          </div>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setEditingPasswordPolicy(false)}>{t("Cancel")}</Button>
            <Button type="submit" loading={busy}>{busy ? t("Saving…") : t("Save")}</Button>
          </div>
        </form>
      </DialogShell>
    )}

    {inviting && manager && (
      <DialogShell labelledBy="invite-colleague-modal-title" description={t("The link expires in seven days. If email fails, copy the link and send it directly.")} onClose={() => setInviting(false)}>
        <div className="modal-head">
          <div>
            <h2 id="invite-colleague-modal-title" className="panel-title">{t("Invite")}</h2>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setInviting(false)}><X size={16} /></Button>
        </div>
        <form className="message-form" onSubmit={(event) => void invite(event)}>
          <div className="form-grid">
            <div className="field"><Label htmlFor="invite-email">{t("Email address")} *</Label><Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder={t("colleague@example.com")} /></div>
            <div className="field"><Label htmlFor="invite-role">{t("Role")}</Label><Select id="invite-role" value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}><option value="TEACHER">{t("Teacher")}</option><option value="MANAGER">{t("Manager")}</option></Select></div>
          </div>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setInviting(false)}>{t("Cancel")}</Button>
            <Button type="submit" loading={busy}><Mail size={14} />{busy ? t("Sending…") : t("Invite")}</Button>
          </div>
        </form>
      </DialogShell>
    )}
    {exporting && manager && (
      <DialogShell labelledBy="export-verify-modal-title" description={t("Enter your account password to download a full JSON export of your center's grades, classes, students, and sessions.")} onClose={() => setExporting(false)}>
        <div className="modal-head">
          <div>
            <h2 id="export-verify-modal-title" className="panel-title">{t("Verify to export workspace data")}</h2>
            <p className="panel-subtitle">{t("Enter your account password to download a full JSON export of your center's grades, classes, students, and sessions.")}</p>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} onClick={() => setExporting(false)}><X size={16} /></Button>
        </div>
        <form className="message-form" onSubmit={(event) => void exportWorkspaceData(event)}>
          {exportError && <div className="auth-error mb-3" role="alert">{t(exportError)}</div>}
          <div className="field">
            <Label htmlFor="export-password">{t("Current password")} *</Label>
            <Input id="export-password" type="password" autoFocus autoComplete="current-password" value={exportPassword} onChange={(event) => setExportPassword(event.target.value)} required />
          </div>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setExporting(false)}>{t("Cancel")}</Button>
            <Button type="submit" loading={busy}><Download size={14} />{busy ? t("Verifying…") : t("Export")}</Button>
          </div>
        </form>
      </DialogShell>
    )}
  </main>;
}
