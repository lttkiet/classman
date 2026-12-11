"use client";

import { Check, Circle } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { evaluatePassword, type PasswordPolicy } from "@/lib/password-policy";

export function PasswordChecklist({
  password,
  confirmPassword,
  policy,
}: {
  password: string;
  confirmPassword: string;
  policy: PasswordPolicy;
}) {
  const { t } = useLanguage();
  const checks = evaluatePassword(password, policy);
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <ul
      aria-live="polite"
      className="space-y-1.5 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-xs"
    >
      {checks.map((item) => (
        <li
          key={item.id}
          className={`flex items-center gap-2 ${item.passed ? "text-emerald-700 font-medium" : "text-muted-foreground"}`}
        >
          {item.passed ? <Check size={13} className="shrink-0" /> : <Circle size={12} className="shrink-0 opacity-60" />}
          <span>{t(item.labelKey, item.labelParams)}</span>
        </li>
      ))}
      <li
        className={`flex items-center gap-2 ${
          passwordsMatch
            ? "text-emerald-700 font-medium"
            : mismatch
              ? "text-destructive font-medium"
              : "text-muted-foreground"
        }`}
      >
        {passwordsMatch ? <Check size={13} className="shrink-0" /> : <Circle size={12} className="shrink-0 opacity-60" />}
        <span>{t(mismatch ? "Passwords do not match" : "Passwords match")}</span>
      </li>
    </ul>
  );
}
