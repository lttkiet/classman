"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, Check, FileText, GraduationCap, Pencil, ReceiptText, Search, Trash2, X } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { DialogShell } from "@/components/ui/dialog";
import { RecurringTuitionDialog } from "@/components/RecurringTuitionDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
  const { currency } = useWorkspaceFormat();
  const { confirm } = useConfirmDialog();
  const calendarDate = (value: string) => formatMediumDate(value, language, "UTC");
  const [data, setData] = useState<GradeDetail | null>(null);
  const [teachers, setTeachers] = useState<{ id: string; name: string }[]>([]);
  const [grades, setGrades] = useState<{ id: string; name: string; status: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [editingTuition, setEditingTuition] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [classSearch, setClassSearch] = useState("");
  const [classStatusFilter, setClassStatusFilter] = useState("ALL");
  const [classTeacherFilter, setClassTeacherFilter] = useState("ALL");
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkTeacherId, setBulkTeacherId] = useState("");
  const [bulkGradeId, setBulkGradeId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/grades/${gradeId}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load this grade.");
      setData(result.data);
      if (result.data?.isManager) {
        const [teamRes, gradesRes] = await Promise.all([
          fetch("/api/v1/team", { cache: "no-store" }),
          fetch("/api/v1/grades", { cache: "no-store" }),
        ]);
        if (teamRes.ok) {
          const teamJson = await teamRes.json();
          setTeachers((teamJson.data ?? []).map((member: { user: { id: string; name: string } }) => member.user));
        }
        if (gradesRes.ok) {
          const gradesJson = await gradesRes.json();
          setGrades((gradesJson.data ?? []).map((grade: { id: string; name: string; status: string }) => grade));
        }
      }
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

  async function bulkPatchClasses(payload: Record<string, unknown>) {
    if (!selectedClassIds.length) return;
    setBulkBusy(true);
    setError("");
    setNotice("");
    try {
      const results = await Promise.all(selectedClassIds.map(async (id) => {
        const res = await fetch(`/api/v1/classes/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) return { id, ok: true as const };
        const json = await res.json().catch(() => ({}));
        return { id, ok: false as const, error: String(json.error ?? "") };
      }));
      const failed = results.filter((res) => !res.ok);
      if (failed.length) {
        setError(failed[0]?.error || t("{count} class(es) could not be updated.", { count: failed.length }));
        setSelectedClassIds(failed.map((item) => item.id));
      } else {
        setSelectedClassIds([]);
      }
      await load();
      if (failed.length < results.length) setNotice(t("Classes updated."));
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkDeleteClasses() {
    if (!selectedClassIds.length) return;
    if (!(await confirm({
      title: t("Delete {count} selected?", { count: selectedClassIds.length }),
      description: t("This permanently removes the selected classes. This cannot be undone."),
      confirmLabel: t("Delete"),
    }))) return;
    setBulkBusy(true);
    setError("");
    setNotice("");
    try {
      const results = await Promise.all(selectedClassIds.map(async (id) => {
        const res = await fetch(`/api/v1/classes/${id}`, { method: "DELETE" });
        if (res.ok) return { id, ok: true as const };
        const json = await res.json().catch(() => ({}));
        return { id, ok: false as const, error: String(json.error ?? "") };
      }));
      const failed = results.filter((res) => !res.ok);
      if (failed.length) {
        setError(failed[0]?.error || t("{count} class(es) could not be deleted.", { count: failed.length }));
        setSelectedClassIds(failed.map((item) => item.id));
      } else {
        setSelectedClassIds([]);
      }
      await load();
      if (failed.length < results.length) setNotice(t("Classes deleted."));
    } finally {
      setBulkBusy(false);
    }
  }

  function formatPeriod(startDate: string | null, endDate: string | null) {
    if (startDate && endDate) return `${calendarDate(startDate)} – ${calendarDate(endDate)}`;
    if (startDate) return t("From {date}", { date: calendarDate(startDate) });
    if (endDate) return t("Until {date}", { date: calendarDate(endDate) });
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

  const teacherOptions = teachers.length
    ? teachers
    : [...new Map(data.classes.filter((cls) => cls.mainTeacher).map((cls) => [cls.mainTeacher!.id, cls.mainTeacher!])).values()];

  const filteredClasses = data.classes.filter((cls) => {
    if (classStatusFilter !== "ALL" && cls.status !== classStatusFilter) return false;
    if (classTeacherFilter === "UNASSIGNED" && cls.mainTeacher) return false;
    if (classTeacherFilter !== "ALL" && classTeacherFilter !== "UNASSIGNED" && cls.mainTeacher?.id !== classTeacherFilter) return false;
    if (classSearch && !`${cls.name} ${cls.subject ?? ""} ${cls.level ?? ""} ${cls.description ?? ""} ${cls.mainTeacher?.name ?? ""}`.toLowerCase().includes(classSearch.toLowerCase())) return false;
    return true;
  });
  const hasClassFilters = Boolean(classSearch || classStatusFilter !== "ALL" || classTeacherFilter !== "ALL");
  const selectedClasses = data.classes.filter((cls) => selectedClassIds.includes(cls.id));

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

        {data.classes.length > 0 && (
          <div className="section-toolbar" style={{ padding: "0 16px 12px" }}>
            <label className="search-field"><Search size={14} /><Input aria-label={t("Search classes")} placeholder={t("Search classes…")} value={classSearch} onChange={(event) => setClassSearch(event.target.value)} /></label>
            <Select aria-label={t("Filter by teacher")} value={classTeacherFilter} onChange={(event) => setClassTeacherFilter(event.target.value)} className="w-[170px] max-sm:w-full">
              <option value="ALL">{t("All teachers")}</option>
              {teacherOptions.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
              <option value="UNASSIGNED">{t("Unassigned")}</option>
            </Select>
            <Select aria-label={t("Filter by status")} value={classStatusFilter} onChange={(event) => setClassStatusFilter(event.target.value)} className="w-[155px] max-sm:w-full">
              <option value="ALL">{t("All statuses")}</option>
              <option value="ACTIVE">{t("Active")}</option>
              <option value="ARCHIVED">{t("Archived")}</option>
            </Select>
            {hasClassFilters && (
              <div className="filter-chips">
                {classSearch && <span className="filter-chip">{t("Search: {query}", { query: classSearch })}<Button variant="ghost" size="sm" onClick={() => setClassSearch("")} aria-label={t("Clear search")}>×</Button></span>}
                {classTeacherFilter !== "ALL" && <span className="filter-chip">{t("Teacher")}: {classTeacherFilter === "UNASSIGNED" ? t("Unassigned") : (teacherOptions.find((item) => item.id === classTeacherFilter)?.name ?? classTeacherFilter)}<Button variant="ghost" size="sm" onClick={() => setClassTeacherFilter("ALL")} aria-label={t("Clear teacher filter")}>×</Button></span>}
                {classStatusFilter !== "ALL" && <span className="filter-chip">{t("Status: {status}", { status: t(classStatusFilter.toLowerCase()) })}<Button variant="ghost" size="sm" onClick={() => setClassStatusFilter("ALL")} aria-label={t("Clear status filter")}>×</Button></span>}
                <Button variant="ghost" size="sm" onClick={() => { setClassSearch(""); setClassTeacherFilter("ALL"); setClassStatusFilter("ALL"); }}>{t("Clear filters")}</Button>
              </div>
            )}
          </div>
        )}

        {data.isManager && selectedClasses.length > 0 && (
          <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm" role="region" aria-label={t("Class bulk actions")}>
            <div className="flex items-center gap-2">
              <strong>{t("{count} selected", { count: selectedClasses.length })}</strong>
              <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelectedClassIds([])}>{t("Clear")}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedClasses.some((cls) => cls.status !== "ARCHIVED") && (
                <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatchClasses({ status: "ARCHIVED" })}>
                  <Archive size={13} />{t("Archive")}
                </Button>
              )}
              {selectedClasses.some((cls) => cls.status === "ARCHIVED") && (
                <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatchClasses({ status: "ACTIVE" })}>
                  <ArchiveRestore size={13} />{t("Restore")}
                </Button>
              )}
              <div className="flex items-center gap-1.5 max-sm:w-full">
                <Select aria-label={t("Assign teacher to selected")} value={bulkTeacherId} onChange={(event) => setBulkTeacherId(event.target.value)} className="h-9 w-[155px] max-sm:flex-1">
                  <option value="">{t("Teacher…")}</option>
                  <option value="__UNASSIGNED__">{t("Unassigned")}</option>
                  {teacherOptions.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                </Select>
                <Button type="button" variant="outline" size="sm" disabled={bulkBusy || !bulkTeacherId} onClick={() => { const next = bulkTeacherId === "__UNASSIGNED__" ? null : bulkTeacherId; setBulkTeacherId(""); void bulkPatchClasses({ mainTeacherId: next }); }}>{t("Assign")}</Button>
              </div>
              <div className="flex items-center gap-1.5 max-sm:w-full">
                <Select aria-label={t("Move selected classes to grade")} value={bulkGradeId} onChange={(event) => setBulkGradeId(event.target.value)} className="h-9 w-[145px] max-sm:flex-1">
                  <option value="">{t("Grade…")}</option>
                  <option value="__NONE__">{t("No grade")}</option>
                  {grades.filter((grade) => grade.id !== gradeId && grade.status !== "ARCHIVED").map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
                </Select>
                <Button type="button" variant="outline" size="sm" disabled={bulkBusy || !bulkGradeId} onClick={() => { const next = bulkGradeId === "__NONE__" ? null : bulkGradeId; setBulkGradeId(""); void bulkPatchClasses({ gradeId: next }); }}>{t("Move")}</Button>
              </div>
              <Button type="button" variant="destructive" size="sm" disabled={bulkBusy} onClick={() => void bulkDeleteClasses()}>
                <Trash2 size={13} />{t("Delete")}
              </Button>
            </div>
          </div>
        )}

        <div className="table-wrap">
          <Table className="data-table compact-table">
            <thead>
              <tr>
                {data.isManager && (
                  <th className="w-10">
                    <Checkbox
                      aria-label={t("Select all classes")}
                      checked={filteredClasses.length > 0 && filteredClasses.every((cls) => selectedClassIds.includes(cls.id))}
                      onCheckedChange={(checked) => setSelectedClassIds(checked ? filteredClasses.map((cls) => cls.id) : [])}
                    />
                  </th>
                )}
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
              {filteredClasses.map((cls) => (
                <tr key={cls.id}>
                  {data.isManager && (
                    <td>
                      <Checkbox
                        aria-label={t("Select class")}
                        checked={selectedClassIds.includes(cls.id)}
                        onCheckedChange={(checked) => setSelectedClassIds((current) => checked ? [...current, cls.id] : current.filter((id) => id !== cls.id))}
                      />
                    </td>
                  )}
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
              {!filteredClasses.length && (
                <tr>
                  <td colSpan={data.isManager ? 9 : 8}>
                    <div className="empty-state" style={{ padding: "24px 0" }}>
                      <GraduationCap size={20} color="var(--green)" />
                      <div className="empty-title">{hasClassFilters ? t("No matching classes") : t("No classes yet")}</div>
                      {hasClassFilters ? (
                        <Button type="button" variant="ghost" size="sm" onClick={() => { setClassSearch(""); setClassTeacherFilter("ALL"); setClassStatusFilter("ALL"); }}>{t("Clear filters")}</Button>
                      ) : (
                        <Button asChild variant="outline" size="sm">
                          <Link href="/classes">{t("Add class")}</Link>
                        </Button>
                      )}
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
