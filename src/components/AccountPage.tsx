"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { Copy, KeyRound, Mail, Pencil, ShieldCheck, X } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { DialogShell } from "@/components/ui/dialog";
import { PasswordChecklist } from "@/components/PasswordChecklist";
import { DEFAULT_PASSWORD_POLICY, normalizePasswordPolicy, validatePasswordAgainstPolicy, type PasswordPolicy } from "@/lib/password-policy";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AccountUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  twoFactorEnabled: boolean;
};

type BrowserSession = {
  id: string;
  token: string;
  createdAt: string;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
};

type FactorSetup = {
  totpURI: string;
  qrDataUrl: string;
  secret: string;
  backupCodes: string[];
  verified: boolean;
};

type AccountModal =
  | null
  | "edit-name"
  | "change-email"
  | "change-password"
  | "two-factor-setup"
  | "two-factor-codes"
  | "two-factor-disable";

const initials = (name: string) => name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();

export function AccountPage({ user }: { user: AccountUser }) {
  const { t, language } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const { confirm } = useConfirmDialog();
  const router = useRouter();
  const sessionState = authClient.useSession();
  const [modal, setModal] = useState<AccountModal>(null);
  const [name, setName] = useState(user.name);
  const [notifPrefs, setNotifPrefs] = useState({
    sessions: true,
    homework: true,
    fees: true,
    announcements: true,
  });
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordPolicy, setPasswordPolicy] = useState<PasswordPolicy>(DEFAULT_PASSWORD_POLICY);
  const [factorPassword, setFactorPassword] = useState("");
  const [factorCode, setFactorCode] = useState("");
  const [factorSetup, setFactorSetup] = useState<FactorSetup | null>(null);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(user.twoFactorEnabled);
  const [sessions, setSessions] = useState<BrowserSession[]>([]);
  const [busy, setBusy] = useState(false);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const currentSessionId = sessionState.data?.session.id;

  const loadSessions = useCallback(async () => {
    setSessionsBusy(true);
    try {
      const result = await authClient.listSessions();
      if (result.error) throw new Error(result.error.message ?? "Could not load active sessions.");
      setSessions((result.data ?? []).map((session) => ({
        id: session.id,
        token: session.token,
        createdAt: String(session.createdAt),
        expiresAt: String(session.expiresAt),
        ipAddress: session.ipAddress ?? null,
        userAgent: session.userAgent ?? null,
      })));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load active sessions.");
    } finally {
      setSessionsBusy(false);
    }
  }, []);

  useEffect(() => { void Promise.resolve().then(loadSessions); }, [loadSessions]);
  useEffect(() => {
    fetch("/api/v1/account/preferences", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json();
        if (result.data) setNotifPrefs(result.data);
      })
      .catch(() => undefined);
    fetch("/api/v1/settings", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json();
        if (result.data?.center) setPasswordPolicy(normalizePasswordPolicy(result.data.center));
      })
      .catch(() => undefined);
  }, []);

  function openModal(next: AccountModal) {
    setError("");
    setNotice("");
    if (next === "edit-name") setName(user.name);
    if (next === "change-email") setNewEmail("");
    if (next === "change-password") {
      setCurrentPassword("");
      setNextPassword("");
      setConfirmPassword("");
    }
    if (next === "two-factor-setup" || next === "two-factor-codes" || next === "two-factor-disable") {
      setFactorPassword("");
      setFactorCode("");
      if (next === "two-factor-setup") setFactorSetup(null);
    }
    setModal(next);
  }

  function closeModal() {
    setModal(null);
    setFactorSetup(null);
    setFactorPassword("");
    setFactorCode("");
  }

  async function toggleNotifPref(key: keyof typeof notifPrefs, checked: boolean) {
    const next = { ...notifPrefs, [key]: checked };
    setNotifPrefs(next);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/v1/account/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error("Could not save notification preferences.");
      setNotice(t("Notification preferences saved."));
    } catch (cause) {
      setNotifPrefs(notifPrefs);
      setError(cause instanceof Error ? cause.message : "Could not save notification preferences.");
    }
  }

  async function deleteAccount() {
    if (!(await confirm({
      title: t("Delete your account?"),
      description: t("This permanently removes your account and sign-in access. This cannot be undone."),
      confirmLabel: t("Delete account"),
    }))) return;
    beginAction();
    try {
      const result = await authClient.deleteUser({ callbackURL: "/login" });
      if (result.error) throw new Error(result.error.message ?? "Could not delete your account.");
      router.replace("/login");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete your account.");
    } finally {
      setBusy(false);
    }
  }

  function beginAction() {
    setBusy(true);
    setError("");
    setNotice("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    beginAction();
    try {
      const result = await authClient.updateUser({ name: name.trim() });
      if (result.error) throw new Error(result.error.message ?? "Could not update your profile.");
      setModal(null);
      setNotice(t("Profile details saved."));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your profile.");
    } finally {
      setBusy(false);
    }
  }

  async function requestEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    beginAction();
    try {
      const result = await authClient.changeEmail({ newEmail: newEmail.trim(), callbackURL: "/account" });
      if (result.error) throw new Error(result.error.message ?? "Could not request an email change.");
      setNewEmail("");
      setModal(null);
      setNotice(t("If this change can be completed, a confirmation link will be sent to your current email."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not request an email change.");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const policyError = validatePasswordAgainstPolicy(nextPassword, passwordPolicy);
    if (policyError) {
      setError(t(policyError));
      return;
    }
    if (nextPassword !== confirmPassword) {
      setError(t("The new passwords do not match."));
      return;
    }
    beginAction();
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword: nextPassword,
        revokeOtherSessions: true,
      });
      if (result.error) throw new Error(result.error.message ?? "Could not change your password.");
      setCurrentPassword("");
      setNextPassword("");
      setConfirmPassword("");
      setModal(null);
      setNotice(t("Password changed. Other sessions have been signed out."));
      await loadSessions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change your password.");
    } finally {
      setBusy(false);
    }
  }

  async function beginTwoFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    beginAction();
    try {
      const result = await authClient.twoFactor.enable({ password: factorPassword, method: "totp", issuer: "Classman" });
      if (result.error) throw new Error(result.error.message ?? "Could not start two-factor setup.");
      if (!result.data || result.data.method !== "totp") throw new Error("Authenticator setup is unavailable.");
      let secret = "";
      try { secret = new URL(result.data.totpURI).searchParams.get("secret") ?? ""; } catch { /* URI validation is handled by the server. */ }
      const qrDataUrl = await QRCode.toDataURL(result.data.totpURI, { width: 192, margin: 1 });
      setFactorSetup({ totpURI: result.data.totpURI, qrDataUrl, secret, backupCodes: result.data.backupCodes, verified: false });
      setFactorCode("");
      setFactorPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start two-factor setup.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerateBackupCodes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    beginAction();
    try {
      const result = await authClient.twoFactor.generateBackupCodes({ password: factorPassword });
      if (result.error) throw new Error(result.error.message ?? "Could not generate new recovery codes.");
      setFactorSetup({ totpURI: "", qrDataUrl: "", secret: "", backupCodes: result.data?.backupCodes ?? [], verified: true });
      setFactorPassword("");
      setNotice(t("New recovery codes generated. Save them now."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate new recovery codes.");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t("{item} copied.", { item: t(label) }));
    } catch {
      setError(t("Could not copy automatically. Select and copy manually."));
    }
  }

  async function verifyTwoFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    beginAction();
    try {
      const result = await authClient.twoFactor.verifyTotp({ code: factorCode.trim() });
      if (result.error) throw new Error(result.error.message ?? "That authenticator code was not accepted.");
      setTwoFactorEnabled(true);
      setFactorSetup((setup) => setup ? { ...setup, verified: true } : setup);
      setFactorCode("");
      setNotice(t("Two-factor authentication is enabled. Save your recovery codes now."));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That authenticator code was not accepted.");
    } finally {
      setBusy(false);
    }
  }

  async function disableTwoFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    beginAction();
    try {
      const result = await authClient.twoFactor.disable({ password: factorPassword });
      if (result.error) throw new Error(result.error.message ?? "Could not disable two-factor authentication.");
      setTwoFactorEnabled(false);
      setFactorSetup(null);
      setFactorPassword("");
      setModal(null);
      setNotice(t("Two-factor authentication is disabled."));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not disable two-factor authentication.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeSession(token: string) {
    beginAction();
    try {
      const result = await authClient.revokeSession({ token });
      if (result.error) throw new Error(result.error.message ?? "Could not sign out this session.");
      setNotice(t("Session signed out."));
      await loadSessions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out this session.");
    } finally {
      setBusy(false);
    }
  }

  function sessionDate(value: string) {
    return formatDateTime(value, language, timezone);
  }

  return <main className="page-content">
    <div className="page-heading"><div><div className="eyebrow">{t("Personal")}</div><h1>{t("Account")}</h1></div><div className="profile-avatar" aria-hidden="true">{initials(user.name || user.email)}</div></div>
    {error && !modal && <div className="auth-error" role="alert">{t(error)}<Button variant="ghost" size="sm" onClick={() => setError("")}>{t("Dismiss error")}</Button></div>}
    {notice && <div className="transfer-notice" role="status">{t(notice)}</div>}

    <div className="settings-layout">
      <section className="panel">
        <div className="panel-header"><div><h2 className="panel-title">{t("Profile")}</h2></div></div>
        <div className="record-panel">
          <div className="team-row" style={{ paddingLeft: 18, paddingRight: 18 }}>
            <div className="team-info"><strong>{t("Name")}</strong><span>{user.name}</span></div>
            <Button type="button" variant="ghost" size="sm" onClick={() => openModal("edit-name")} aria-label={t("Edit name")}><Pencil size={13} /></Button>
          </div>
          <div className="team-row" style={{ paddingLeft: 18, paddingRight: 18 }}>
            <div className="team-info">
              <div className="flex flex-wrap items-center gap-2"><strong>{t("Email address")}</strong><Badge variant={user.emailVerified ? "secondary" : "destructive"}>{t(user.emailVerified ? "Verified" : "Unverified")}</Badge></div>
              <span>{user.email}</span>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => openModal("change-email")}><Mail size={13} />{t("Change")}</Button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2 className="panel-title">{t("Security")}</h2></div><Badge variant={twoFactorEnabled ? "secondary" : "outline"}>{t(twoFactorEnabled ? "2FA enabled" : "2FA off")}</Badge></div>
        <div className="record-panel">
          <div className="team-row" style={{ paddingLeft: 18, paddingRight: 18 }}>
            <div className="team-info"><strong>{t("Password")}</strong><span>••••••••</span></div>
            <Button type="button" variant="outline" size="sm" onClick={() => openModal("change-password")}><KeyRound size={13} />{t("Change")}</Button>
          </div>
          <div className="team-row" style={{ paddingLeft: 18, paddingRight: 18 }}>
            <div className="team-info"><strong>{t("Two-factor authentication")}</strong><span>{twoFactorEnabled ? t("On") : t("Off")}</span></div>
            {twoFactorEnabled ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => openModal("two-factor-codes")}>{t("Recovery codes")}</Button>
                <Button type="button" variant="destructive" size="sm" onClick={() => openModal("two-factor-disable")}>{t("Disable 2FA")}</Button>
              </div>
            ) : (
              <Button type="button" size="sm" onClick={() => openModal("two-factor-setup")}><ShieldCheck size={13} />{t("Set up")}</Button>
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2 className="panel-title">{t("Active sessions")}</h2></div><Button type="button" variant="outline" size="sm" loading={sessionsBusy} onClick={() => void loadSessions()}>{t("Refresh")}</Button></div>
        <div className="record-panel">
          {sessions.map((session) => {
            const current = session.id === currentSessionId;
            return <div className="team-row" key={session.id}>
              <div className="team-info"><div className="flex flex-wrap items-center gap-2"><strong>{current ? t("This device") : session.userAgent || t("Unknown device")}</strong>{current && <Badge>{t("Current")}</Badge>}</div><span>{sessionDate(session.createdAt)}{session.ipAddress ? ` · ${session.ipAddress}` : ""}</span></div>
              {!current && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void revokeSession(session.token)}>{t("Sign out")}</Button>}
            </div>;
          })}
          {!sessionsBusy && sessions.length === 0 && <p className="empty-copy" style={{ padding: 18 }}>{t("No sessions")}</p>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2 className="panel-title">{t("Notification preferences")}</h2></div></div>
        <div className="message-form">
          {[
            { key: "sessions", label: "Session and schedule reminders", desc: "Upcoming lessons, cover assignments, and cancellations." },
            { key: "homework", label: "Homework and progress updates", desc: "Student submissions and progress milestones." },
            { key: "fees", label: "Fee and payment notices", desc: "Overdue charges and recorded payments." },
            { key: "announcements", label: "Team and center announcements", desc: "Invitations, role changes, and center updates." },
          ].map((item) => (
            <label key={item.key} className="check-line allocation-line">
              <Checkbox
                checked={notifPrefs[item.key as keyof typeof notifPrefs]}
                onCheckedChange={(checked) => void toggleNotifPref(item.key as keyof typeof notifPrefs, checked)}
              />
              <span>
                <strong>{t(item.label)}</strong>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="panel" style={{ borderColor: "hsl(var(--destructive) / 0.35)" }}>
        <div className="panel-header"><div><h2 className="panel-title" style={{ color: "hsl(var(--destructive))" }}>{t("Danger zone")}</h2></div></div>
        <div className="message-form">
          <p className="field-hint">{t("Deleting your account permanently removes your profile and active sessions. If you are the sole owner of a center, transfer or remove the workspace first.")}</p>
          <div className="form-actions"><Button type="button" variant="destructive" disabled={busy} onClick={() => void deleteAccount()}>{t("Delete account")}</Button></div>
        </div>
      </section>
    </div>

    {modal === "edit-name" && <DialogShell labelledBy="edit-name-heading" description={t("Your name appears to teammates across the workspace.")} onClose={closeModal}>
      <header className="modal-head"><div><h2 id="edit-name-heading">{t("Edit name")}</h2></div><Button variant="ghost" size="sm" onClick={closeModal} aria-label={t("Close")}><X size={17} /></Button></header>
      <form className="modal-body" onSubmit={(event) => void saveProfile(event)}>
        {error && <div className="auth-error mb-3" role="alert">{t(error)}</div>}
        <div className="field"><Label htmlFor="account-name">{t("Name")} *</Label><Input id="account-name" autoFocus autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required /></div>
        <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" loading={busy} disabled={name.trim() === user.name || name.trim().length < 2}>{busy ? t("Saving…") : t("Save")}</Button></div>
      </form>
    </DialogShell>}

    {modal === "change-email" && <DialogShell labelledBy="change-email-heading" description={t("Changing your email requires confirmation at your current address.")} onClose={closeModal}>
      <header className="modal-head"><div><h2 id="change-email-heading">{t("Change email address")}</h2><p>{t("Changing your email requires confirmation at your current address.")}</p></div><Button variant="ghost" size="sm" onClick={closeModal} aria-label={t("Close")}><X size={17} /></Button></header>
      <form className="modal-body" onSubmit={(event) => void requestEmailChange(event)}>
        {error && <div className="auth-error mb-3" role="alert">{t(error)}</div>}
        <div className="field"><Label htmlFor="new-account-email">{t("New email address")} *</Label><Input id="new-account-email" type="email" autoFocus autoComplete="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} required /></div>
        <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" loading={busy}>{t("Change")}</Button></div>
      </form>
    </DialogShell>}

    {modal === "change-password" && <DialogShell labelledBy="change-password-heading" description={t("Use your current password to set a new one. Other sessions will be signed out.")} onClose={closeModal}>
      <header className="modal-head"><div><h2 id="change-password-heading">{t("Change password")}</h2></div><Button variant="ghost" size="sm" onClick={closeModal} aria-label={t("Close")}><X size={17} /></Button></header>
      <form className="modal-body" onSubmit={(event) => void changePassword(event)}>
        {error && <div className="auth-error mb-3" role="alert">{t(error)}</div>}
        <div className="grid gap-3">
          <div className="field"><Label htmlFor="current-password">{t("Current password")} *</Label><Input id="current-password" type="password" autoFocus autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></div>
          <div className="field"><Label htmlFor="new-password">{t("New password")} *</Label><Input id="new-password" type="password" autoComplete="new-password" value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} minLength={passwordPolicy.minLength} required /></div>
          <div className="field"><Label htmlFor="confirm-password">{t("Confirm new password")} *</Label><Input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={passwordPolicy.minLength} required /></div>
          <PasswordChecklist password={nextPassword} confirmPassword={confirmPassword} policy={passwordPolicy} />
        </div>
        <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" loading={busy}>{busy ? t("Updating…") : t("Update")}</Button></div>
      </form>
    </DialogShell>}

    {(modal === "two-factor-setup" || modal === "two-factor-codes" || modal === "two-factor-disable") && (
      <DialogShell labelledBy="two-factor-modal-heading" description={t("Two-factor authentication settings.")} onClose={closeModal}>
        <header className="modal-head">
          <div>
            <h2 id="two-factor-modal-heading">{t(modal === "two-factor-disable" ? "Disable two-factor authentication" : modal === "two-factor-codes" ? "Recovery codes" : "Set up two-factor authentication")}</h2>
            <p>{t(modal === "two-factor-disable" ? "Confirm your password to remove authenticator verification." : modal === "two-factor-codes" ? "Generate a fresh set of one-time recovery codes." : "Protect sign-ins with an authenticator app.")}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={closeModal} aria-label={t("Close")}><X size={17} /></Button>
        </header>
        <div className="modal-body">
          {error && <div className="auth-error mb-3" role="alert">{t(error)}</div>}
          {modal === "two-factor-disable" ? (
            <form className="grid gap-3" onSubmit={(event) => void disableTwoFactor(event)}>
              <div className="field"><Label htmlFor="disable-two-factor-password">{t("Current password")} *</Label><Input id="disable-two-factor-password" type="password" autoFocus autoComplete="current-password" value={factorPassword} onChange={(event) => setFactorPassword(event.target.value)} required /></div>
              <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" variant="destructive" loading={busy}>{t("Disable two-factor authentication")}</Button></div>
            </form>
          ) : factorSetup ? (
            !factorSetup.verified ? (
              <div className="grid gap-4">
                <p className="field-hint">{t("Scan this QR code with your authenticator app (or enter the setup key manually), then enter one 6-digit code to verify and enable two-factor authentication.")}</p>
                {factorSetup.qrDataUrl && (
                  <div className="flex justify-center rounded-lg border border-border bg-white p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={factorSetup.qrDataUrl} alt={t("Authenticator QR code")} width={192} height={192} />
                  </div>
                )}
                <div className="field">
                  <Label htmlFor="authenticator-key">{t("Setup key")}</Label>
                  <div className="flex items-center gap-2">
                    <Input id="authenticator-key" value={factorSetup.secret} readOnly className="font-mono text-xs" />
                    <Button type="button" variant="outline" size="sm" onClick={() => void copyText(factorSetup.secret, "Setup key")} aria-label={t("Copy setup key")}><Copy size={13} /></Button>
                  </div>
                </div>
                <form className="grid gap-3" onSubmit={(event) => void verifyTwoFactor(event)}>
                  <div className="field"><Label htmlFor="setup-code">{t("Enter 6-digit verification code")} *</Label><Input id="setup-code" autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="123456" value={factorCode} onChange={(event) => setFactorCode(event.target.value)} required /></div>
                  <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" loading={busy}>{t("Verify and enable")}</Button></div>
                </form>
              </div>
            ) : (
              <div className="grid gap-4">
                <p className="field-hint">{t("Save these one-time recovery codes now. Each code can be used once if you lose your authenticator device, and they will not be shown again.")}</p>
                <ul className="recovery-code-list">{factorSetup.backupCodes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
                <div className="modal-actions">
                  <Button type="button" variant="outline" onClick={() => void copyText(factorSetup.backupCodes.join("\n"), "Recovery codes")}><Copy size={13} />{t("Copy recovery codes")}</Button>
                  <Button type="button" onClick={closeModal}>{t("I saved my recovery codes")}</Button>
                </div>
              </div>
            )
          ) : modal === "two-factor-codes" ? (
            <form className="grid gap-3" onSubmit={(event) => void regenerateBackupCodes(event)}>
              <div className="field"><Label htmlFor="regen-two-factor-password">{t("Current password")} *</Label><Input id="regen-two-factor-password" type="password" autoFocus autoComplete="current-password" value={factorPassword} onChange={(event) => setFactorPassword(event.target.value)} required /></div>
              <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" loading={busy}>{t("Create new recovery codes")}</Button></div>
            </form>
          ) : (
            <form className="grid gap-3" onSubmit={(event) => void beginTwoFactor(event)}>
              <div className="field"><Label htmlFor="enable-two-factor-password">{t("Confirm your password to begin")} *</Label><Input id="enable-two-factor-password" type="password" autoFocus autoComplete="current-password" value={factorPassword} onChange={(event) => setFactorPassword(event.target.value)} required /></div>
              <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={closeModal}>{t("Cancel")}</Button><Button type="submit" loading={busy}>{t("Set up authenticator")}</Button></div>
            </form>
          )}
        </div>
      </DialogShell>
    )}
  </main>;
}
