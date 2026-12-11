"use client";

import { FormEvent, useState } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { zonedDateTimeToIso } from "@/lib/format";
import { DialogShell } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

export type RecurringTuitionTarget = {
  id: string;
  name: string;
  tuitionType?: string | null;
  tuitionAmount?: number | null;
  tuitionPeriodType?: string | null;
  tuitionCredits?: number | null;
};

export function RecurringTuitionDialog({
  targetType,
  targets,
  initialTargetId,
  onClose,
  onSaved,
}: {
  targetType: "CLASS" | "GRADE";
  targets: RecurringTuitionTarget[];
  initialTargetId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const [selectedId, setSelectedId] = useState(initialTargetId ?? targets[0]?.id ?? "");
  const initialTarget = targets.find((item) => item.id === (initialTargetId ?? targets[0]?.id));
  const [tuitionType, setTuitionType] = useState<string>(initialTarget?.tuitionType ?? "FIXED_PERIOD");
  const [periodType, setPeriodType] = useState<string>(initialTarget?.tuitionPeriodType ?? "MONTH");
  const [amount, setAmount] = useState<string>(initialTarget?.tuitionAmount ? String(initialTarget.tuitionAmount) : "");
  const [credits, setCredits] = useState<string>(initialTarget?.tuitionCredits ? String(initialTarget.tuitionCredits) : "");
  const [generateCharges, setGenerateCharges] = useState(false);
  const [chargeDescription, setChargeDescription] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function handleTargetChange(nextId: string) {
    setSelectedId(nextId);
    const match = targets.find((item) => item.id === nextId);
    setTuitionType(match?.tuitionType ?? "FIXED_PERIOD");
    setPeriodType(match?.tuitionPeriodType ?? "MONTH");
    setAmount(match?.tuitionAmount ? String(match.tuitionAmount) : "");
    setCredits(match?.tuitionCredits ? String(match.tuitionCredits) : "");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/tuition/recurring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          targetId: selectedId,
          tuitionType: tuitionType || null,
          tuitionAmount: tuitionType && amount ? Number(amount) : null,
          tuitionPeriodType: tuitionType === "FIXED_PERIOD" ? periodType : null,
          tuitionCredits: tuitionType === "PACKAGE" && credits ? Number(credits) : null,
          generateCharges: Boolean(tuitionType && generateCharges),
          chargeDescription: chargeDescription.trim() || undefined,
          dueAt: dueAt ? zonedDateTimeToIso(dueAt, "00:00", timezone) : null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save recurring tuition.");
      const created = result.data?.chargesCreated ?? 0;
      onSaved(
        generateCharges
          ? t("Recurring tuition saved. {count} charges created.", { count: created })
          : t("Recurring tuition saved."),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save recurring tuition.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogShell
      labelledBy="recurring-tuition-heading"
      description={t("Set default monthly, term, or package tuition and optionally generate charges for active students.")}
      onClose={onClose}
    >
      <header className="modal-head">
        <div>
          <h2 id="recurring-tuition-heading">{t("Recurring tuition")}</h2>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label={t("Close")}>
          <X size={17} />
        </Button>
      </header>
      <form className="modal-body" onSubmit={(event) => void submit(event)}>
        {error && <div className="auth-error mb-3" role="alert">{t(error)}</div>}
        <div className="form-grid">
          {targets.length > 1 && (
            <div className="field full">
              <Label htmlFor="tuition-target">{t(targetType === "CLASS" ? "Class" : "Grade")} *</Label>
              <Select id="tuition-target" value={selectedId} onChange={(event) => handleTargetChange(event.target.value)} required>
                {targets.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </Select>
            </div>
          )}
          <div className="field">
            <Label htmlFor="recurring-tuition-type">{t("Tuition plan")}</Label>
            <Select id="recurring-tuition-type" value={tuitionType} onChange={(event) => setTuitionType(event.target.value)}>
              <option value="FIXED_PERIOD">{t("Fixed period")}</option>
              <option value="PACKAGE">{t("Prepaid package")}</option>
              <option value="">{t("Not set")}</option>
            </Select>
          </div>
          {tuitionType === "FIXED_PERIOD" && (
            <div className="field">
              <Label htmlFor="recurring-period-type">{t("Billing cycle")}</Label>
              <Select id="recurring-period-type" value={periodType} onChange={(event) => setPeriodType(event.target.value)}>
                <option value="MONTH">{t("Monthly")}</option>
                <option value="TERM">{t("Per term")}</option>
              </Select>
            </div>
          )}
          {tuitionType === "PACKAGE" && (
            <div className="field">
              <Label htmlFor="recurring-credits">{t("Lesson credits")}</Label>
              <Input id="recurring-credits" type="number" min={1} value={credits} onChange={(event) => setCredits(event.target.value)} />
            </div>
          )}
          {tuitionType && (
            <div className="field full">
              <Label htmlFor="recurring-amount">{t("Amount")} *</Label>
              <Input id="recurring-amount" type="number" min={1} required value={amount} onChange={(event) => setAmount(event.target.value)} />
            </div>
          )}
        </div>

        {tuitionType && (
          <div className="mt-4 space-y-3 rounded-lg border border-border/70 bg-muted/30 p-3">
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <Checkbox checked={generateCharges} onCheckedChange={(checked) => setGenerateCharges(checked)} />
              <span>{t("Generate charges for active students now")}</span>
            </label>
            {generateCharges && (
              <div className="form-grid">
                <div className="field">
                  <Label htmlFor="recurring-charge-desc">{t("Charge description")}</Label>
                  <Input
                    id="recurring-charge-desc"
                    value={chargeDescription}
                    onChange={(event) => setChargeDescription(event.target.value)}
                    placeholder={t("e.g. Monthly tuition · Dec 2026")}
                  />
                </div>
                <div className="field">
                  <Label htmlFor="recurring-due-at">{t("Due date")}</Label>
                  <Input id="recurring-due-at" type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="modal-actions">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>{t("Cancel")}</Button>
          <Button type="submit" loading={busy}>{busy ? t("Saving…") : t("Save")}</Button>
        </div>
      </form>
    </DialogShell>
  );
}
