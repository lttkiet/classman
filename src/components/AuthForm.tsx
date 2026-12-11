"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { BookOpenCheck, Eye, EyeOff, Lock, Mail, AlertCircle } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LanguageSelect, useLanguage } from "@/components/LanguageProvider";
import { PasswordChecklist } from "@/components/PasswordChecklist";
import { DEFAULT_PASSWORD_POLICY, normalizePasswordPolicy, validatePasswordAgainstPolicy, type PasswordPolicy } from "@/lib/password-policy";

type Mode = "login" | "register" | "forgot" | "reset" | "two-factor" | "recovery-prompt";

export function AuthForm({ initialMode, supportContact }: { initialMode: Mode; supportContact?: { email?: string; url?: string } }) {
  const { t } = useLanguage();
  const params = useSearchParams();
  const invite = params.get("invite");
  const token = params.get("token");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordPolicy, setPasswordPolicy] = useState<PasswordPolicy>(DEFAULT_PASSWORD_POLICY);
  const [rememberMe, setRememberMe] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [pendingPassword, setPendingPassword] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const destination = invite ? `/invite/${invite}` : "/dashboard";

  useEffect(() => {
    if (mode === "register" && invite) {
      fetch(`/api/v1/invitations/${invite}`).then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "This invitation is invalid or has expired.");
        setInviteEmail(result.data.email);
        setEmail(result.data.email);
        if (result.data.passwordPolicy) {
          setPasswordPolicy(normalizePasswordPolicy(result.data.passwordPolicy));
        }
      }).catch((cause) => setError(cause instanceof Error ? cause.message : "This invitation is unavailable."));
      return;
    }
    if (mode === "reset") {
      fetch("/api/v1/auth/password-policy", { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) return;
          const result = await response.json();
          if (result.data) setPasswordPolicy(normalizePasswordPolicy(result.data));
        })
        .catch(() => undefined);
    }
  }, [invite, mode]);

  function switchMode(next: Mode) {
    setMode(next);
    setConfirmPassword("");
    setError("");
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "login") {
        const result = await authClient.signIn.email({ email, password, rememberMe, callbackURL: destination });
        if (result.error) throw new Error(result.error.message ?? "Unable to sign in.");
        if (result.data && "twoFactorRedirect" in result.data && result.data.twoFactorRedirect) {
          setPendingPassword(password);
          setPassword("");
          setMode("two-factor");
          return;
        }
        window.location.assign(destination);
      } else if (mode === "two-factor") {
        const result = useRecoveryCode
          ? await authClient.twoFactor.verifyBackupCode({ code: verificationCode, trustDevice: rememberMe })
          : await authClient.twoFactor.verifyTotp({ code: verificationCode, trustDevice: rememberMe });
        if (result.error) throw new Error(result.error.message ?? "Unable to verify this code.");
        if (useRecoveryCode) {
          setVerificationCode("");
          setMode("recovery-prompt");
          return;
        }
        setPendingPassword("");
        window.location.assign(destination);
      } else if (mode === "register") {
        if (!invite || !inviteEmail) throw new Error("Open the invitation link from the center administrator to create an account.");
        const policyError = validatePasswordAgainstPolicy(password, passwordPolicy);
        if (policyError) throw new Error(policyError);
        if (password !== confirmPassword) throw new Error("The new passwords do not match.");
        const response = await fetch("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-center-invitation": invite },
          body: JSON.stringify({ name, email, password, confirmPassword, callbackURL: destination }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? result.error?.message ?? "Unable to create your account.");
        setMessage("Check your inbox for a verification link. We’ll take you to your workspace after you verify your email.");
      } else if (mode === "forgot") {
        const result = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
        if (result.error) throw new Error(result.error.message ?? "Unable to send the reset email.");
        setMessage("If an account uses that email, a password reset link is on its way.");
      } else {
        if (!token) throw new Error("That password reset link is missing its token.");
        const policyError = validatePasswordAgainstPolicy(password, passwordPolicy);
        if (policyError) throw new Error(policyError);
        if (password !== confirmPassword) throw new Error("The new passwords do not match.");
        const result = await authClient.resetPassword({ newPassword: password, token });
        if (result.error) throw new Error(result.error.message ?? "Unable to reset your password.");
        setMessage("Your password is updated. You can sign in now.");
        switchMode("login");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecoveryDecision(disableTwoFactor: boolean) {
    if (!disableTwoFactor) {
      setPendingPassword("");
      window.location.assign(destination);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await authClient.twoFactor.disable({ password: pendingPassword });
      if (result.error) throw new Error(result.error.message ?? "Could not disable two-factor authentication.");
      setPendingPassword("");
      window.location.assign(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not disable two-factor authentication.");
      setBusy(false);
    }
  }

  const title = mode === "login"
    ? "Welcome back"
    : mode === "register"
      ? "Activate your account"
      : mode === "forgot"
        ? "Reset your password"
        : mode === "reset"
          ? "Choose a new password"
          : mode === "recovery-prompt"
            ? "Disable two-factor authentication?"
            : "Verify your account";
  const subtitle = mode === "login" || mode === "register" || mode === "forgot" || mode === "reset"
    ? ""
    : mode === "recovery-prompt"
            ? "You signed in using a one-time recovery code. If you lost access to your authenticator app, you can disable 2FA now and set it up again later."
            : "Enter a code from your authenticator app to finish signing in.";

  return <main className="auth-wrap">
    <aside className="auth-aside">
      <div className="brand"><div className="brand-mark"><BookOpenCheck size={19} /></div><div><div className="brand-name" style={{ color: "white" }}>Classman</div></div></div>
      <div className="auth-aside-main"><h1>{t("More time for teaching. Less time chasing details.")}</h1></div>
      <div className="auth-quote">{t("“I can see my whole week at a glance and still give each student the attention they deserve.”")}<strong>— {t("A note from the teaching desk")}</strong></div>
    </aside>
    <section className="auth-main">
      <div className="auth-card">
        <div className="auth-language"><LanguageSelect /></div>
        <div className="brand auth-mobile-brand"><div className="brand-mark"><BookOpenCheck size={19} /></div><div><div className="brand-name">Classman</div></div></div>
        <h2>{t(title)}</h2>{subtitle && <p>{t(subtitle)}</p>}
        {mode === "recovery-prompt" ? (
          <div className="auth-fields">
            <Button type="button" className="auth-submit" loading={busy} onClick={() => void handleRecoveryDecision(true)}>
              {busy ? t("Please wait…") : t("Disable 2FA and continue")}
            </Button>
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void handleRecoveryDecision(false)}>
              {t("Keep 2FA enabled")}
            </Button>
          </div>
        ) : mode === "register" && !invite ? <>
          <div role="status" className="auth-error">{t("Accounts are created by invitation. Ask your center administrator to invite you.")}</div>
          {supportContact && <div className="auth-switch">{t("Need help getting access?")} <SupportContactLinks contact={supportContact} t={t} /></div>}
        </> : <form onSubmit={submit} className="auth-fields">
          {mode === "register" && invite && <div className="field"><label className="field-label" htmlFor="name">{t("Your name")}</label><Input id="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} placeholder="Jamie Parker" /></div>}
          {mode !== "reset" && mode !== "two-factor" && <div className="field"><label className="field-label" htmlFor="email">{t("Email address")}</label><Input id="email" icon={<Mail size={14} />} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} readOnly={mode === "register"} required placeholder="you@example.com" /></div>}
          {mode === "two-factor" && <div className="field"><label className="field-label" htmlFor="verification-code">{t(useRecoveryCode ? "Recovery code" : "Authenticator code")}</label><Input id="verification-code" autoComplete="one-time-code" inputMode={useRecoveryCode ? "text" : "numeric"} pattern={useRecoveryCode ? undefined : "[0-9]{6}"} maxLength={useRecoveryCode ? undefined : 6} value={verificationCode} onChange={(event) => setVerificationCode(event.target.value)} required /></div>}
          {(mode === "login" || mode === "register" || mode === "reset") && (<div className="field"><label className="field-label" htmlFor="password">{t(mode === "reset" ? "New password" : "Password")}</label><div className="password-field"><Input id="password" className="pr-10" icon={<Lock size={14} />} type={showPassword ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={mode === "login" ? 8 : passwordPolicy.minLength} /><Button type="button" variant="ghost" size="sm" aria-label={showPassword ? t("Hide password") : t("Show password")} onClick={() => setShowPassword((prev) => !prev)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</Button></div></div>)}
          {(mode === "register" || mode === "reset") && (
            <>
              <div className="field">
                <label className="field-label" htmlFor="confirm-password">{t(mode === "reset" ? "Confirm new password" : "Confirm password")}</label>
                <div className="password-field">
                  <Input id="confirm-password" className="pr-10" icon={<Lock size={14} />} type={showPassword ? "text" : "password"} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required minLength={passwordPolicy.minLength} />
                </div>
              </div>
              <PasswordChecklist password={password} confirmPassword={confirmPassword} policy={passwordPolicy} />
            </>
          )}
          {mode === "login" && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2"><Checkbox id="remember-me" checked={rememberMe} onCheckedChange={(checked) => setRememberMe(checked)} /><Label htmlFor="remember-me" className="text-sm font-normal">{t("Remember me")}</Label></div>
              <Button type="button" variant="ghost" size="sm" className="h-auto px-1 py-1 text-sm" onClick={() => switchMode("forgot")}>{t("Forgot password?")}</Button>
            </div>
          )}
          {mode === "two-factor" && <Button type="button" variant="link" size="sm" className="justify-start px-0" onClick={() => { setUseRecoveryCode((value) => !value); setVerificationCode(""); }}>{t(useRecoveryCode ? "Use authenticator code" : "Use a recovery code")}</Button>}
          <Button type="submit" className="auth-submit" loading={busy} disabled={mode === "register" && (!invite || !inviteEmail)}>{busy ? t("Please wait…") : t(mode === "login" ? "Sign in" : mode === "register" ? "Activate account" : mode === "forgot" ? "Send reset link" : mode === "reset" ? "Update password" : "Verify code")}</Button>
        </form>}
        {error && <div role="alert" className="auth-error"><AlertCircle size={14} />{t(error)}</div>}
        {message && <div role="status" className="transfer-notice">{t(message)}</div>}
        {mode !== "recovery-prompt" && <div className="auth-switch">{mode === "login" ? invite ? <>{t("Already invited? ")}<Link href={`/register?invite=${invite}`}>{t("Activate your account")}</Link></> : <>{t("Ask your center administrator for an invitation.")} {supportContact && <SupportContactLinks contact={supportContact} t={t} />}</> : mode === "register" ? <>{t("Already have an account? ")}<Link href={`/login?invite=${invite}`}>{t("Sign in")}</Link></> : <Button variant="ghost" size="sm" onClick={() => switchMode("login")}>{t("Back to sign in")}</Button>}</div>}
      </div>
    </section>
  </main>;
}

function SupportContactLinks({ contact, t }: {
  contact: { email?: string; url?: string };
  t: (text: string) => string;
}) {
  const subject = encodeURIComponent("Classman access request");
  return <span className="support-contact-links">
    {contact.url && <a href={contact.url} target="_blank" rel="noreferrer">{t("Contact support")}</a>}
    {contact.email && <a href={`mailto:${contact.email}?subject=${subject}`}>{t("Email support")}</a>}
  </span>;
}
