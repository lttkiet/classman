"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Check, FileText, GraduationCap, Pencil, ReceiptText, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { DialogShell } from "@/components/ui/dialog";
import { RecurringTuitionDialog } from "@/components/RecurringTuitionDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Table } from "@/components/ui/table";
import { formatMediumDate, formatMoney } from "@/lib/format";

type GradeClass = {
  id: string;
  name: string;
  subject: string | null;
  level: string | null;
  description: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  mainTeacher: { id: string; name: string; email: string } | null;
  learners: { learnerId: string }[];
  enrolments: { learnerId: string }[];
  schedulePatterns: { id: string; weekdays: string; startTime: string; endTime: string }[];
};

type GradeDocument = {
  id: string;
  title: string;
  description: string | null;
  fileName: string;
};

type GradeDetail = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  tuitionType: string | null;
  tuitionAmount: number | null;
  tuitionPeriodType: string | null;
  tuitionCredits: number | null;
  isManager: boolean;
  classes: GradeClass[];
  documents: GradeDocument[];
};

const weekdayLabel: Record<number, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };

export function GradePage({ gradeId }: { gradeId: string }) {
  const { t, language } = useLanguage();
  const { timezone, currency } = useWorkspaceFormat();
  const date = (value: string) => formatMediumDate(value, language, timezone);
  const [data, setData] = useState<GradeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [editingTuition, setEditingTuition] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/grades/${gradeId}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load this grade.");
      setData(result.data);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this grade.");
    } finally {
      setLoading(false);
    }
  }, [gradeId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  function openEdit() {
    if (!data) return;
    setEditName(data.name);
    setEditDescription(data.description ?? "");
    setEditStatus(data.status || "ACTIVE");
    setEditing(true);
  }

  async function saveGrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/grades/${gradeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          description: editDescription || null,
          status: editStatus,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save this grade.");
      setEditing(false);
      setNotice(t("{item} saved.", { item: t("grade") }));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this grade.");
    } finally {
      setSaving(false);
    }
  }

  function formatPeriod(startDate: string | null, endDate: string | null) {
    if (startDate && endDate) return `${date(startDate)} – ${date(endDate)}`;
    if (startDate) return t("From {date}", { date: date(startDate) });
    if (endDate) return t("Until {date}", { date: date(endDate) });
    return "—";
  }

  function formatSchedule(patterns: GradeClass["schedulePatterns"]) {
    if (!patterns.length) return "—";
    return patterns
      .map((pattern) => {
        const days = pattern.weekdays
          .split(",")
          .map((d) => weekdayLabel[Number(d)])
          .filter(Boolean)
          .join(" · ");
        return `${days} ${pattern.startTime}–${pattern.endTime}`;
      })
      .join("; ");
  }

  if (loading) {
    return (
      <main className="page-content">
        <div className="panel empty-state">
          <div className="empty-title">{t("Loading grade…")}</div>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="page-content">
        <div className="auth-error">{t(error || "Grade not found.")}</div>
        <Link href="/grades" className="text-link">← {t("Grades")}</Link>
      </main>
    );
  }

  return (
    <main className="page-content">
      <div className="page-heading">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1>{data.name}</h1>
            <Badge variant={data.status === "ACTIVE" ? "default" : "secondary"}>
              {t(data.status === "ACTIVE" ? "Active" : "Archived")}
            </Badge>
          </div>
          <p>
            {data.description || t("{count} classes", { count: data.classes.length })}
            {data.tuitionAmount ? ` · ${t(data.tuitionType === "PACKAGE" ? "Prepaid package" : data.tuitionPeriodType === "TERM" ? "Per term" : "Monthly")}: ${formatMoney(data.tuitionAmount, currency, language)}` : ""}
          </p>
        </div>
        <div className="lesson-actions">
          {data.isManager && (
            <>
              <Button type="button" variant="outline" onClick={() => setEditingTuition(true)}>
                <ReceiptText size={14} />
                {t("Tuition")}
              </Button>
              <Button type="button" variant="outline" onClick={openEdit}>
                <Pencil size={14} />
                {t("Edit")}
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="auth-error" role="alert">
          {t(error)}
          <Button variant="ghost" size="sm" onClick={() => setError("")} aria-label={t("Dismiss error")}><X size={13} /></Button>
        </div>
      )}
      {notice && (
        <div className="transfer-notice" role="status">
          <Check size={14} />
          {t(notice)}
        </div>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">{t("Classes in this grade")}</h2>
          </div>
          <Badge>{t("{count} classes", { count: data.classes.length })}</Badge>
        </div>

        <div className="table-wrap">
          <Table className="data-table compact-table">
            <thead>
              <tr>
                <th>{t("Class")}</th>
                <th className="hidden md:table-cell">{t("Subject")}</th>
                <th className="hidden md:table-cell">{t("Level")}</th>
                <th className="hidden md:table-cell">{t("Main teacher")}</th>
                <th className="hidden md:table-cell">{t("Period")}</th>
                <th className="hidden md:table-cell">{t("Weekly schedule")}</th>
                <th>{t("Students")}</th>
                <th>{t("Status")}</th>
              </tr>
            </thead>
            <tbody>
              {data.classes.map((cls) => (
                <tr key={cls.id}>
                  <td>
                    <Link href={`/classes/${cls.id}`} className="person-name text-link">
                      {cls.name}
                    </Link>
                    {cls.description && (
                      <div className="person-sub">{cls.description}</div>
                    )}
                  </td>
                  <td className="hidden md:table-cell">{cls.subject || "—"}</td>
                  <td className="hidden md:table-cell">{cls.level || "—"}</td>
                  <td className="hidden md:table-cell">{cls.mainTeacher?.name || "—"}</td>
                  <td className="hidden md:table-cell">{formatPeriod(cls.startDate, cls.endDate)}</td>
                  <td className="hidden md:table-cell">{formatSchedule(cls.schedulePatterns)}</td>
                  <td>{new Set([...cls.learners.map((entry) => entry.learnerId), ...cls.enrolments.map((entry) => entry.learnerId)]).size}</td>
                  <td>
                    <Badge variant={cls.status === "ACTIVE" ? "default" : "secondary"}>
                      {t(cls.status === "ACTIVE" ? "Active" : "Archived")}
                    </Badge>
                  </td>
                </tr>
              ))}
              {!data.classes.length && (
                <tr>
                  <td colSpan={8}>
                    <div className="empty-state" style={{ padding: "24px 0" }}>
                      <GraduationCap size={20} color="var(--green)" />
                      <div className="empty-title">{t("No classes yet")}</div>
                      <Button asChild variant="outline" size="sm">
                        <Link href="/classes">{t("Add class")}</Link>
                      </Button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 18 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">{t("Grade materials")}</h2>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/library">{t("Library")}</Link>
          </Button>
        </div>
        <div className="record-panel">
          {data.documents.map((document) => (
            <div className="record-line" key={document.id}>
              <FileText size={14} />
              <div style={{ flex: 1 }}>
                <strong>{document.title}</strong>
                <span>{document.fileName}{document.description ? ` · ${document.description}` : ""}</span>
              </div>
              <a href={`/api/v1/library/${document.id}`} className="text-link">{t("Download")}</a>
            </div>
          ))}
          {!data.documents.length && (
            <p className="empty-copy" style={{ padding: 18 }}>
              {t("No materials yet")}{" "}
              <Link href="/library" className="text-link">{t("Library")}</Link>
            </p>
          )}
        </div>
      </section>

      {editing && (
        <DialogShell labelledBy="edit-grade-heading" onClose={() => setEditing(false)}>
          <header className="modal-head">
            <div>
              <h2 id="edit-grade-heading">{t("Edit grade")}</h2>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)} aria-label={t("Close")}>
              <X size={17} />
            </Button>
          </header>
          <form className="modal-body" onSubmit={(event) => void saveGrade(event)}>
            <div className="form-grid">
              <div className="field">
                <Label htmlFor="edit-grade-name">{t("Grade name")} *</Label>
                <Input id="edit-grade-name" value={editName} onChange={(event) => setEditName(event.target.value)} required maxLength={80} />
              </div>
              <div className="field">
                <Label htmlFor="edit-grade-status">{t("Status")}</Label>
                <Select id="edit-grade-status" value={editStatus} onChange={(event) => setEditStatus(event.target.value)}>
                  <option value="ACTIVE">{t("Active")}</option>
                  <option value="ARCHIVED">{t("Archived")}</option>
                </Select>
              </div>
              <div className="field full">
                <Label htmlFor="edit-grade-description">{t("Description")}</Label>
                <Textarea id="edit-grade-description" value={editDescription} onChange={(event) => setEditDescription(event.target.value)} />
              </div>
            </div>
            <div className="modal-actions">
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>{t("Cancel")}</Button>
              <Button type="submit" loading={saving}>{saving ? t("Saving…") : t("Save changes")}</Button>
            </div>
          </form>
        </DialogShell>
      )}
      {editingTuition && data.isManager && (
        <RecurringTuitionDialog
          targetType="GRADE"
          targets={[data]}
          initialTargetId={data.id}
          onClose={() => setEditingTuition(false)}
          onSaved={(message) => {
            setEditingTuition(false);
            setNotice(message);
            void load();
          }}
        />
      )}
    </main>
  );
}
