"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, BookOpen, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardList, Columns3, Download, GraduationCap, MessageSquare, Plus, Search, SlidersHorizontal, Eye, Send, UsersRound, X, Trash2, Pencil, UserPlus } from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import { useWorkspaceFormat } from "@/components/WorkspaceFormatProvider";
import { formatDateTime, formatLocalDateTimeInput, formatMediumDate } from "@/lib/format";
import Link from "next/link";
import { DialogShell } from "@/components/ui/dialog";
import { useConfirmDialog } from "@/components/ui/confirm-provider";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { recordPayload } from "@/lib/record-form";

type Resource = "grades" | "learners" | "groups" | "sessions" | "lessons" | "notes" | "assignments" | "progress";
type Field = { name: string; label: string; kind?: "text" | "email" | "textarea" | "select" | "datetime-local" | "date" | "number"; required?: boolean; full?: boolean; options?: { label: string; value: string }[] };
type Config = { resource: Resource; title: string; description: string; singular: string; icon: typeof UsersRound; columns: { key: string; label: string }[]; fields: Field[]; createRole?: boolean };
type JsonValue = string | number | boolean | null | undefined | Date | JsonRow | JsonRow[];
type JsonRow = { [key: string]: JsonValue };

const TOAST_DELAY_MS = 2500;

const baseConfigs: Record<string, Config> = {
  grades: { resource: "grades", title: "Grades", description: "", singular: "grade", icon: GraduationCap, columns: [{ key: "name", label: "Grade" }, { key: "classes.length", label: "Classes" }, { key: "description", label: "About" }, { key: "status", label: "Status" }], fields: [{ name: "name", label: "Grade name", required: true }, { name: "description", label: "Description", kind: "textarea", full: true }] },
  learners: { resource: "learners", title: "Students", description: "", singular: "student", icon: GraduationCap, columns: [{ key: "name", label: "Student" }, { key: "level", label: "Level" }, { key: "goal", label: "Learning goal" }, { key: "assignedTeacher.name", label: "Teacher" }, { key: "status", label: "Status" }], fields: [{ name: "name", label: "Student name", required: true }, { name: "groupId", label: "Class", kind: "select", required: true, full: true }, { name: "email", label: "Email", kind: "email" }, { name: "phone", label: "Phone" }, { name: "level", label: "Current level" }, { name: "goal", label: "Learning goal", kind: "textarea", full: true }, { name: "assignedTeacherId", label: "Assigned teacher", kind: "select", full: true }, { name: "notes", label: "Notes", kind: "textarea", full: true }] },
  groups: { resource: "groups", title: "Classes", description: "", singular: "class", icon: UsersRound, columns: [{ key: "name", label: "Class" }, { key: "subject", label: "Subject" }, { key: "mainTeacher.name", label: "Main teacher" }, { key: "learners.length", label: "Students" }, { key: "level", label: "Level" }, { key: "period", label: "Period" }, { key: "status", label: "Status" }], fields: [{ name: "name", label: "Class label", required: true }, { name: "subject", label: "Subject", required: true }, { name: "level", label: "Level (optional)" }, { name: "mainTeacherId", label: "Main teacher", kind: "select", full: true }, { name: "gradeId", label: "School grade (optional)", kind: "select", full: true }, { name: "startDate", label: "Start date", kind: "date" }, { name: "endDate", label: "End date", kind: "date" }, { name: "description", label: "Description", kind: "textarea", full: true }] },
  schedule: { resource: "sessions", title: "Teaching schedule", description: "", singular: "session", icon: CalendarDays, columns: [{ key: "startsAt", label: "Date & time" }, { key: "title", label: "Session" }, { key: "learner.name", label: "Student or class" }, { key: "teacher.name", label: "Teacher" }, { key: "attendance", label: "Attendance" }, { key: "status", label: "Status" }], fields: [{ name: "title", label: "Session title", required: true }, { name: "learnerId", label: "One-to-one student", kind: "select" }, { name: "groupId", label: "Class", kind: "select" }, { name: "teacherId", label: "Assigned teacher", kind: "select" }, { name: "startsAt", label: "Starts at", kind: "datetime-local", required: true }, { name: "endsAt", label: "Ends at", kind: "datetime-local", required: true }, { name: "attendance", label: "Attendance", kind: "select", options: [{ label: "Not marked", value: "NOT_MARKED" }, { label: "Present", value: "PRESENT" }, { label: "Absent", value: "ABSENT" }, { label: "Late", value: "LATE" }, { label: "Excused", value: "EXCUSED" }] }, { name: "status", label: "Session status", kind: "select", options: [{ label: "Scheduled", value: "SCHEDULED" }, { label: "Completed", value: "COMPLETED" }, { label: "Cancelled", value: "CANCELLED" }] }, { name: "location", label: "Location or meeting link", full: true }] },
  lessons: { resource: "lessons", title: "Lesson library", description: "", singular: "lesson", icon: BookOpen, columns: [{ key: "title", label: "Lesson" }, { key: "subject", label: "Subject" }, { key: "level", label: "Level" }, { key: "grade.name", label: "Grade" }, { key: "group.name", label: "Class" }, { key: "content", label: "Plan" }, { key: "status", label: "Status" }], fields: [{ name: "title", label: "Lesson title", required: true }, { name: "subject", label: "Subject" }, { name: "level", label: "Level" }, { name: "status", label: "Status", kind: "select", options: [{ label: "Active", value: "ACTIVE" }, { label: "Archived", value: "ARCHIVED" }] }, { name: "gradeId", label: "School grade (optional)", kind: "select" }, { name: "groupId", label: "Class (optional)", kind: "select" }, { name: "content", label: "Lesson plan", kind: "textarea", full: true }, { name: "materials", label: "Materials or links", kind: "textarea", full: true }] },
  notes: { resource: "notes", title: "Session notes", description: "", singular: "note", icon: BookOpen, columns: [{ key: "title", label: "Note" }, { key: "learner.name", label: "Student" }, { key: "session.title", label: "Session" }, { key: "content", label: "Observation" }, { key: "teacher.name", label: "Teacher" }, { key: "createdAt", label: "Added" }], fields: [{ name: "learnerId", label: "Student", kind: "select", required: true }, { name: "sessionId", label: "Session (optional)", kind: "select" }, { name: "title", label: "Note title", required: true }, { name: "visibility", label: "Visibility", kind: "select", options: [{ label: "Shared with current teachers", value: "SHARED" }, { label: "Private to me", value: "PRIVATE" }] }, { name: "content", label: "Session note", kind: "textarea", full: true }] },
  assignments: { resource: "assignments", title: "Homework", description: "", singular: "assignment", icon: ClipboardList, columns: [{ key: "title", label: "Assignment" }, { key: "learner.name", label: "Class or student" }, { key: "dueAt", label: "Due" }, { key: "status", label: "Status" }], fields: [{ name: "title", label: "Assignment title", required: true }, { name: "groupId", label: "Class", kind: "select" }, { name: "learnerId", label: "One-to-one student", kind: "select" }, { name: "dueAt", label: "Due date", kind: "datetime-local" }, { name: "status", label: "Status", kind: "select", options: [{ label: "Assigned", value: "ASSIGNED" }, { label: "Needs review", value: "NEEDS_REVIEW" }, { label: "Completed", value: "COMPLETED" }] }, { name: "description", label: "Instructions", kind: "textarea", full: true }] },
  progress: { resource: "progress", title: "Student progress", description: "", singular: "progress update", icon: GraduationCap, columns: [{ key: "learner.name", label: "Student" }, { key: "subject", label: "Subject" }, { key: "metric", label: "Focus" }, { key: "score", label: "Score" }, { key: "note", label: "Observation" }, { key: "recordedAt", label: "Recorded" }], fields: [{ name: "learnerId", label: "Student", kind: "select", required: true }, { name: "subject", label: "Subject", required: true }, { name: "metric", label: "Skill or focus area" }, { name: "score", label: "Progress score (0–100)", kind: "number" }, { name: "note", label: "Observation", kind: "textarea", full: true }] },
};


function valueAt(row: JsonRow, path: string, language: "en" | "vi", t: (text: string) => string, timezone = "Asia/Ho_Chi_Minh") {
  if (path === "learners.length") return String(rowCount(row, "learners"));
  if (path === "classes.length") return String(rowCount(row, "classes"));
  if (path === "period") {
    const start = row.startDate ? formatMediumDate(String(row.startDate), language, "UTC") : "";
    const end = row.endDate ? formatMediumDate(String(row.endDate), language, "UTC") : "";
    if (start && end) return `${start} – ${end}`;
    if (start) return t("From {date}").replace("{date}", start);
    if (end) return t("Until {date}").replace("{date}", end);
    return "—";
  }
  const value = path.split(".").reduce<JsonValue>((current, key) => current && typeof current === "object" && !Array.isArray(current) && !(current instanceof Date) ? (current as JsonRow)[key] : undefined, row);
  if (value === null || value === undefined || value === "") return "—";
  if (value instanceof Date || /At$/.test(path) || path === "startsAt") return path === "startsAt" ? formatDateTime(String(value), language, timezone) : formatMediumDate(String(value), language, timezone);
  if (typeof value === "string" && ["ACTIVE", "ARCHIVED", "SCHEDULED", "COMPLETED", "CANCELLED", "NOT_MARKED", "PRESENT", "ABSENT", "LATE", "EXCUSED", "ASSIGNED", "NEEDS_REVIEW"].includes(value)) return t(value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()));
  return typeof value === "object" ? "—" : String(value);
}

function initials(name: string) { return name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase(); }
function apiResource(resource: string) {
  if (resource === "learners") return "students";
  if (resource === "groups") return "classes";
  if (resource === "assignments") return "homework";
  return resource;
}

function rowCount(row: JsonRow, key: string) { const value = row[key]; return Array.isArray(value) ? value.length : 0; }
function centerLocalValue(value: string | Date, timezone = "Asia/Ho_Chi_Minh") {
  return formatLocalDateTimeInput(value, timezone);
}

export function WorkspacePage({ section, role }: { section: string; role: string }) {
  const { t } = useLanguage();
  const config = baseConfigs[section];
  if (section === "team") return <TeamPage role={role} />;
  if (section === "settings") return <SettingsPage />;
  if (!config) return <section className="page-content"><h1>{t("Page not found")}</h1><p>{t("That workspace section isn’t available.")}</p></section>;
  return <ResourcePage key={config.resource} config={config} role={role} section={section} />;
}

function ResourcePage({ config, role, section }: { config: Config; role: string; section: string }) {
  const { language, t } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const { confirm } = useConfirmDialog();
  const router = useRouter();
  const [rows, setRows] = useState<JsonRow[]>([]);
  const [lookups, setLookups] = useState<Record<string, JsonRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [classFilter, setClassFilter] = useState("ALL");
  const [gradeFilter, setGradeFilter] = useState("ALL");
  const [teacherFilter, setTeacherFilter] = useState("ALL");
  const [levelFilter, setLevelFilter] = useState("ALL");
  const [sizeFilter, setSizeFilter] = useState("ALL");
  const [dueFilter, setDueFilter] = useState("ALL");
  const [attendanceFilter, setAttendanceFilter] = useState("ALL");
  const [studentFilter, setStudentFilter] = useState("ALL");
  const [visibilityFilter, setVisibilityFilter] = useState("ALL");
  const [scheduleFilter, setScheduleFilter] = useState("upcoming");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkGroupId, setBulkGroupId] = useState("");
  const [bulkTeacherId, setBulkTeacherId] = useState("");
  const [bulkGradeId, setBulkGradeId] = useState("");
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [columnOrder, setColumnOrder] = useState<string[]>(() => config.columns.map((column) => column.key));
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editing, setEditing] = useState<JsonRow | null>(null);
  const [viewing, setViewing] = useState<JsonRow | null>(null);
  const [rosterGroup, setRosterGroup] = useState<JsonRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<"deleted" | "saved" | "updated" | null>(null);
  const [bulkCancelOpen, setBulkCancelOpen] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState("");
  const [error, setError] = useState("");
  const manager = role === "OWNER" || role === "MANAGER";
  const canCreate = manager || ["sessions", "notes", "progress"].includes(config.resource);
  const fields = useMemo(() => config.fields
    .filter((field) => manager || !["teacherId", "mainTeacherId", "assignedTeacherId"].includes(field.name))
    .map((field) => manager && field.name === "teacherId" ? { ...field, required: true } : field), [config.fields, manager]);
  const editorConfig = useMemo(() => ({ ...config, fields }), [config, fields]);

  function toggleSort(key: string) {
    if (sortKey === key) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDirection("asc");
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/${apiResource(config.resource)}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load records.");
      setRows((result.data ?? []) as JsonRow[]);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load records.");
    } finally { setLoading(false); }
  }, [config.resource]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  useEffect(() => {
    const needed = [...new Set(fields.filter((field) => field.kind === "select").map((field) => field.name))];
    const endpoints = needed.some((field) => field === "learnerId") ? ["learners"] : [];
    if (needed.some((field) => field === "groupId")) endpoints.push("groups");
    if (needed.some((field) => field === "gradeId")) endpoints.push("grades");
    if (needed.some((field) => field === "sessionId")) endpoints.push("sessions");
    if (manager && needed.some((field) => field === "assignedTeacherId" || field === "teacherId" || field === "mainTeacherId")) endpoints.push("team");
    Promise.all(endpoints.map(async (endpoint) => {
      const response = await fetch(`/api/v1/${apiResource(endpoint)}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) return [endpoint, []] as const;
      return [endpoint, endpoint === "team" ? result.data.map((membership: JsonRow) => ({ id: String((membership.user as JsonRow).id), name: String((membership.user as JsonRow).name), role: membership.role })) : result.data] as const;
    })).then((data) => setLookups(Object.fromEntries(data))).catch(() => undefined);
  }, [fields, manager]);

  const statusOptions = useMemo(() => {
    if (config.resource === "assignments") return ["ASSIGNED", "NEEDS_REVIEW", "COMPLETED"];
    if (config.resource === "sessions") return ["SCHEDULED", "COMPLETED", "CANCELLED"];
    if (["learners", "groups", "grades", "lessons"].includes(config.resource)) return ["ACTIVE", "ARCHIVED"];
    return [];
  }, [config.resource]);

  const teacherOptions = useMemo(() => {
    if (lookups.team?.length) return lookups.team.map((item) => ({ id: String(item.id), name: String(item.name) }));
    const seen = new Map<string, string>();
    for (const row of rows) {
      const teacher = (row.assignedTeacher ?? row.mainTeacher ?? row.teacher) as JsonRow | undefined;
      const teacherId = String(row.assignedTeacherId ?? row.mainTeacherId ?? row.teacherId ?? teacher?.id ?? "");
      if (teacherId && teacher?.name) seen.set(teacherId, String(teacher.name));
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [lookups.team, rows]);

  const levelOptions = useMemo(() => {
    const levels = new Set<string>();
    for (const row of rows) {
      const level = String(row.level ?? "").trim();
      if (level) levels.add(level);
    }
    return [...levels].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const gradeOptions = useMemo(() => {
    if (lookups.grades?.length) return lookups.grades.map((item) => ({ id: String(item.id), name: String(item.name), status: String(item.status ?? "ACTIVE") }));
    const seen = new Map<string, string>();
    for (const row of rows) {
      const grade = row.grade as JsonRow | undefined;
      if (row.gradeId && grade?.name) seen.set(String(row.gradeId), String(grade.name));
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name, status: "ACTIVE" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [lookups.grades, rows]);

  const classOptions = useMemo(() => {
    if (lookups.groups?.length) return lookups.groups.map((item) => ({ id: String(item.id), name: String(item.name), status: String(item.status ?? "ACTIVE") }));
    const seen = new Map<string, string>();
    for (const row of rows) {
      const group = row.group as JsonRow | undefined;
      if (row.groupId && group?.name) seen.set(String(row.groupId), String(group.name));
      for (const listKey of ["groupLinks", "enrolments"] as const) {
        const list = row[listKey];
        if (Array.isArray(list)) {
          for (const item of list) {
            const g = item.group as JsonRow | undefined;
            const id = String(item.groupId ?? g?.id ?? "");
            if (id && g?.name) seen.set(id, String(g.name));
          }
        }
      }
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name, status: "ACTIVE" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [lookups.groups, rows]);

  const studentOptions = useMemo(() => {
    if (lookups.learners?.length) return lookups.learners.map((item) => ({ id: String(item.id), name: String(item.name) }));
    const seen = new Map<string, string>();
    for (const row of rows) {
      const learner = row.learner as JsonRow | undefined;
      if (row.learnerId && learner?.name) seen.set(String(row.learnerId), String(learner.name));
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [lookups.learners, rows]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`classman-cols-${config.resource}`);
      if (saved) window.requestAnimationFrame(() => setHiddenColumns(JSON.parse(saved) as string[]));
    } catch { /* ignore */ }
    try {
      const savedOrder = window.localStorage.getItem(`classman-col-order-${config.resource}`);
      if (!savedOrder) return;
      const parsed: unknown = JSON.parse(savedOrder);
      if (!Array.isArray(parsed)) return;
      const known = config.columns.map((column) => column.key);
      const ordered = parsed.filter((key): key is string => typeof key === "string" && known.includes(key));
      const next = [...ordered, ...known.filter((key) => !ordered.includes(key))];
      window.requestAnimationFrame(() => setColumnOrder(next));
    } catch { /* ignore */ }
  }, [config.resource, config.columns]);

  const orderedColumns = useMemo(
    () => columnOrder.map((key) => config.columns.find((column) => column.key === key)).filter((column): column is Config["columns"][number] => Boolean(column)),
    [columnOrder, config.columns],
  );

  const visibleColumns = useMemo(
    () => orderedColumns.filter((column) => !hiddenColumns.includes(column.key)),
    [orderedColumns, hiddenColumns],
  );

  const redundantSubColumn = config.resource === "grades" ? "classes.length" : config.resource === "groups" ? "learners.length" : null;
  const showSubline = !redundantSubColumn || !visibleColumns.some((column) => column.key === redundantSubColumn);

  function toggleColumn(key: string) {
    setHiddenColumns((current) => {
      const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key];
      if (next.length >= config.columns.length) return current;
      try { window.localStorage.setItem(`classman-cols-${config.resource}`, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  function moveColumn(key: string, direction: -1 | 1) {
    setColumnOrder((current) => {
      const index = current.indexOf(key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      try { window.localStorage.setItem(`classman-col-order-${config.resource}`, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  const filtered = useMemo(() => {
    const searchLower = search.toLowerCase();
    const now = new Date();
    const todayKey = centerLocalValue(now, timezone).slice(0, 10);
    return rows.filter((row) => {
      if (statusFilter !== "ALL" && String(row.status ?? "") !== statusFilter) return false;
      if ((config.resource === "assignments" || config.resource === "sessions") && classFilter !== "ALL") {
        if (classFilter === "ONE_TO_ONE") {
          if (row.groupId) return false;
        } else if (String(row.groupId ?? "") !== classFilter) {
          return false;
        }
      }
      if (config.resource === "lessons" && classFilter !== "ALL") {
        if (classFilter === "NO_CLASS") {
          if (row.groupId) return false;
        } else if (String(row.groupId ?? "") !== classFilter) {
          return false;
        }
      }
      if (config.resource === "learners" && classFilter !== "ALL") {
        const classIds = new Set<string>();
        for (const listKey of ["groupLinks", "enrolments"] as const) {
          const list = row[listKey];
          if (Array.isArray(list)) {
            for (const item of list) {
              const g = item.group as JsonRow | undefined;
              const id = String(item.groupId ?? g?.id ?? "");
              if (id) classIds.add(id);
            }
          }
        }
        if (classFilter === "NO_CLASS") {
          if (classIds.size > 0) return false;
        } else if (!classIds.has(classFilter)) {
          return false;
        }
      }
      if ((config.resource === "groups" || config.resource === "lessons") && gradeFilter !== "ALL") {
        if (gradeFilter === "NO_GRADE") {
          if (row.gradeId) return false;
        } else if (String(row.gradeId ?? "") !== gradeFilter) {
          return false;
        }
      }
      if (["learners", "groups", "sessions"].includes(config.resource) && teacherFilter !== "ALL") {
        const rowTeacherId = config.resource === "learners"
          ? row.assignedTeacherId
          : config.resource === "groups"
            ? row.mainTeacherId
            : row.teacherId;
        if (teacherFilter === "UNASSIGNED") {
          if (rowTeacherId) return false;
        } else if (String(rowTeacherId ?? "") !== teacherFilter) {
          return false;
        }
      }
      if (["learners", "groups", "lessons"].includes(config.resource) && levelFilter !== "ALL") {
        const rowLevel = String(row.level ?? "").trim();
        if (levelFilter === "NO_LEVEL") {
          if (rowLevel) return false;
        } else if (rowLevel !== levelFilter) {
          return false;
        }
      }
      if (config.resource === "grades" && sizeFilter !== "ALL") {
        const count = rowCount(row, "classes");
        if (sizeFilter === "HAS_CLASSES" && count === 0) return false;
        if (sizeFilter === "NO_CLASSES" && count > 0) return false;
      }
      if (config.resource === "groups" && sizeFilter !== "ALL") {
        const count = rowCount(row, "learners");
        if (sizeFilter === "HAS_STUDENTS" && count === 0) return false;
        if (sizeFilter === "NO_STUDENTS" && count > 0) return false;
      }
      if (config.resource === "assignments" && dueFilter !== "ALL") {
        if (dueFilter === "NONE" && row.dueAt) return false;
        if (dueFilter === "OVERDUE" && !(row.dueAt && new Date(String(row.dueAt)) < now && row.status !== "COMPLETED")) return false;
        if (dueFilter === "TODAY" && !(row.dueAt && centerLocalValue(String(row.dueAt), timezone).slice(0, 10) === todayKey)) return false;
        if (dueFilter === "UPCOMING" && !(row.dueAt && new Date(String(row.dueAt)) >= now)) return false;
      }
      if (config.resource === "sessions" && attendanceFilter !== "ALL" && String(row.attendance ?? "") !== attendanceFilter) {
        return false;
      }
      if ((config.resource === "notes" || config.resource === "progress") && studentFilter !== "ALL" && String(row.learnerId ?? "") !== studentFilter) {
        return false;
      }
      if ((config.resource === "notes" || config.resource === "progress") && visibilityFilter !== "ALL" && String(row.visibility ?? "") !== visibilityFilter) {
        return false;
      }
      if (!JSON.stringify(row).toLowerCase().includes(searchLower)) return false;
      if (config.resource !== "sessions" || scheduleFilter === "all") return true;
      const date = new Date(String(row.startsAt));
      if (scheduleFilter === "today") return centerLocalValue(date, timezone).slice(0, 10) === todayKey;
      return row.status === "SCHEDULED" && new Date(String(row.endsAt)) >= now;
    });
  }, [rows, search, statusFilter, classFilter, gradeFilter, teacherFilter, levelFilter, sizeFilter, dueFilter, attendanceFilter, studentFilter, visibilityFilter, scheduleFilter, config.resource, timezone]);

  const sortValue = (row: JsonRow, key: string) => {
    const parts = key.split(".");
    let value: JsonValue = row;
    for (const part of parts) {
      value = value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date) ? (value as JsonRow)[part] : undefined;
    }
    return value;
  };

  const sorted = useMemo(() => {
    if (!sortKey) {
      if (config.resource === "assignments") {
        return [...filtered].sort((a, b) => Number(Boolean(b.groupId)) - Number(Boolean(a.groupId)));
      }
      return filtered;
    }
    return [...filtered].sort((a, b) => {
      const va = sortValue(a, sortKey);
      const vb = sortValue(b, sortKey);
      if (va === vb) return 0;
      if (va === null || va === undefined) return sortDirection === "asc" ? 1 : -1;
      if (vb === null || vb === undefined) return sortDirection === "asc" ? -1 : 1;
      const comparison = String(va).localeCompare(String(vb), undefined, { numeric: true });
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [filtered, sortKey, sortDirection, config.resource]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, page, pageSize]);

  const ResourceIcon = config.icon;
  const primaryColumn = visibleColumns[0];
  const secondaryColumn = visibleColumns[1];

  function primaryValue(row: JsonRow) {
    if (config.resource === "sessions") return valueAt(row, "title", language, t, timezone);
    return primaryColumn ? valueAt(row, primaryColumn.key, language, t, timezone) : "";
  }

  function secondaryValue(row: JsonRow) {
    if (config.resource === "learners") {
      const email = valueAt(row, "email", language, t, timezone);
      return email === "-" ? "" : email;
    }
    if (config.resource === "groups") {
      const count = rowCount(row, "learners");
      return count ? t(count === 1 ? "{count} student" : "{count} students", { count }) : t("No students yet");
    }
    if (config.resource === "grades") {
      const count = rowCount(row, "classes");
      return count ? t("{count} classes", { count }) : t("No classes yet");
    }
    if (config.resource === "sessions") return formatDateTime(String(row.startsAt), language, timezone);
    return secondaryColumn ? valueAt(row, secondaryColumn.key, language, t, timezone) : "";
  }

  function primaryHref(row: JsonRow) {
    if (config.resource === "sessions") return `/sessions/${String(row.id)}`;
    if (config.resource === "learners") return `/students/${String(row.id)}`;
    if (config.resource === "groups") return `/classes/${String(row.id)}`;
    if (config.resource === "grades") return `/grades/${String(row.id)}`;
    return null;
  }

  function badgeFor(row: JsonRow, key: string) {
    const raw = String(row[key] ?? "");
    if (!raw) return null;
    const variant = ["CANCELLED", "ABSENT", "ABSENT_WITH_NOTICE", "ABSENT_WITHOUT_NOTICE"].includes(raw)
      ? "destructive" as const
      : ["LATE", "NEEDS_REVIEW"].includes(raw)
        ? "warning" as const
        : ["SCHEDULED", "ASSIGNED", "EXCUSED"].includes(raw)
          ? "info" as const
          : ["ARCHIVED", "NOT_MARKED", "COMPLETED"].includes(raw)
            ? "secondary" as const
            : "default" as const;
    return <Badge variant={variant}>{valueAt(row, key, language, t, timezone)}</Badge>;
  }

  function rowActions(row: JsonRow) {
    return <>
      <Button variant="ghost" size="sm" title={t("View details")} aria-label={t("View details")} onClick={() => setViewing(row)}><Eye size={14} /></Button>
      {config.resource === "groups" && manager && <Button variant="ghost" size="sm" title={t("Manage roster")} aria-label={t("Manage {name} roster", { name: String(row.name) })} onClick={() => setRosterGroup(row)}><UserPlus size={13} /></Button>}
      {config.resource === "assignments" && !manager && <Button variant="ghost" size="sm" title={t("Toggle completion")} aria-label={t("Toggle assignment completion")} onClick={() => void markAssignment(row)}><Check size={14} /></Button>}
      {(manager || ["sessions", "notes", "progress"].includes(config.resource)) && <Button variant="ghost" size="sm" title={t("Edit")} aria-label={t("Edit {item}", { item: t(config.singular) })} onClick={() => { setEditing(row); setCreating(true); }}><Pencil size={13} /></Button>}
      {manager && <Button variant="ghost" size="sm" title={t("Delete")} aria-label={t("Delete {item}", { item: t(config.singular) })} onClick={() => void remove(row)}><Trash2 size={13} /></Button>}
    </>;
  }

  async function remove(row: JsonRow) {
    if (!(await confirm({ description: t("Delete this {item}? This can’t be undone.", { item: t(config.singular) }), confirmLabel: t("Delete") }))) return;
    const response = await fetch(`/api/v1/${apiResource(config.resource)}/${row.id}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) { setError(result.error ?? "Could not delete this record."); return; }
    setRows((current) => current.filter((item) => item.id !== row.id));
    setToast("deleted");
    setTimeout(() => setToast(null), TOAST_DELAY_MS);
  }

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedIds.includes(String(row.id))),
    [rows, selectedIds],
  );

  const hasActiveFilters = Boolean(
    search
    || statusFilter !== "ALL"
    || classFilter !== "ALL"
    || gradeFilter !== "ALL"
    || teacherFilter !== "ALL"
    || levelFilter !== "ALL"
    || sizeFilter !== "ALL"
    || dueFilter !== "ALL"
    || attendanceFilter !== "ALL"
    || studentFilter !== "ALL"
    || visibilityFilter !== "ALL"
    || (section === "schedule" && scheduleFilter !== "upcoming"),
  );

  const secondaryFilterCount = [
    ["learners", "assignments", "lessons", "sessions"].includes(config.resource) && classFilter !== "ALL",
    ["groups", "lessons"].includes(config.resource) && gradeFilter !== "ALL",
    ["learners", "groups", "sessions"].includes(config.resource) && teacherFilter !== "ALL",
    ["learners", "groups", "lessons"].includes(config.resource) && levelFilter !== "ALL",
    ["grades", "groups"].includes(config.resource) && sizeFilter !== "ALL",
    config.resource === "assignments" && dueFilter !== "ALL",
    config.resource === "sessions" && attendanceFilter !== "ALL",
    ["notes", "progress"].includes(config.resource) && studentFilter !== "ALL",
    ["notes", "progress"].includes(config.resource) && visibilityFilter !== "ALL",
  ].filter(Boolean).length;

  function clearFilters(includeScheduleAll = false) {
    setSearch("");
    setStatusFilter("ALL");
    setClassFilter("ALL");
    setGradeFilter("ALL");
    setTeacherFilter("ALL");
    setLevelFilter("ALL");
    setSizeFilter("ALL");
    setDueFilter("ALL");
    setAttendanceFilter("ALL");
    setStudentFilter("ALL");
    setVisibilityFilter("ALL");
    if (section === "schedule") setScheduleFilter(includeScheduleAll ? "all" : "upcoming");
    setPage(1);
  }

  async function bulkDelete() {
    if (!selectedIds.length) return;
    if (!(await confirm({
      title: t("Delete {count} selected?", { count: selectedIds.length }),
      description: t("This permanently removes the selected records. This cannot be undone."),
      confirmLabel: t("Delete"),
    }))) return;
    setBulkBusy(true);
    setError("");
    try {
      const results = await Promise.all(selectedIds.map(async (id) => {
        const res = await fetch(`/api/v1/${apiResource(config.resource)}/${id}`, { method: "DELETE" });
        if (res.ok) return { id, ok: true as const };
        const json = await res.json().catch(() => ({}));
        return { id, ok: false as const, error: String(json.error ?? "") };
      }));
      const failed = results.filter((res) => !res.ok);
      if (failed.length) {
        setError(failed[0]?.error || t("{count} item(s) could not be deleted.", { count: failed.length }));
        setSelectedIds(failed.map((item) => item.id));
      } else {
        setSelectedIds([]);
      }
      await load();
      if (failed.length < results.length) {
        setToast("deleted");
        setTimeout(() => setToast(null), TOAST_DELAY_MS);
      }
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkPatch(payload: Record<string, unknown>) {
    if (!selectedIds.length) return;
    setBulkBusy(true);
    setError("");
    try {
      const results = await Promise.all(selectedIds.map(async (id) => {
        const res = await fetch(`/api/v1/${apiResource(config.resource)}/${id}`, {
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
        setError(failed[0]?.error || t("{count} item(s) could not be updated.", { count: failed.length }));
        setSelectedIds(failed.map((item) => item.id));
      } else {
        setSelectedIds([]);
      }
      await load();
      if (failed.length < results.length) {
        setToast("updated");
        setTimeout(() => setToast(null), TOAST_DELAY_MS);
      }
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkAddToClass() {
    if (!selectedIds.length || !bulkGroupId) return;
    setBulkBusy(true);
    setError("");
    try {
      const results = await Promise.all(selectedIds.map(async (learnerId) => {
        const res = await fetch(`/api/v1/classes/${bulkGroupId}/students`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ learnerId }),
        });
        if (res.ok) return { id: learnerId, ok: true as const };
        const json = await res.json().catch(() => ({}));
        return { id: learnerId, ok: false as const, error: String(json.error ?? "") };
      }));
      const failed = results.filter((res) => !res.ok);
      if (failed.length) {
        setError(failed[0]?.error || t("{count} item(s) could not be updated.", { count: failed.length }));
        setSelectedIds(failed.map((item) => item.id));
      } else {
        setSelectedIds([]);
        setBulkGroupId("");
      }
      await load();
      if (failed.length < results.length) {
        setToast("updated");
        setTimeout(() => setToast(null), TOAST_DELAY_MS);
      }
    } finally {
      setBulkBusy(false);
    }
  }

  function exportCsv(exportRows: JsonRow[] = sorted) {
    const cols = visibleColumns;
    const escape = (val: string) => {
      const safe = /^\s*[=+\-@\t\r]/.test(val) ? `'${val}` : val;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const header = cols.map((col) => escape(t(col.label))).join(",");
    const body = exportRows.map((row) => cols.map((col) => escape(valueAt(row, col.key, language, t, timezone))).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${apiResource(config.resource)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function markAssignment(row: JsonRow) {
    const next = row.status === "COMPLETED" ? "ASSIGNED" : "COMPLETED";
    const response = await fetch(`/api/v1/homework/${row.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next, completedAt: next === "COMPLETED" ? new Date().toISOString() : null }) });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? "Could not update assignment."); return; }
    await load();
  }

  return <main className="page-content">
    <div className="page-heading"><div><h1>{t(config.title)}</h1></div>{canCreate && <Button aria-label={t("Add {item}", { item: t(config.singular) })} onClick={() => { setEditing(null); setCreating(true); }}><Plus size={15} /> <span>{t("Add {item}", { item: t(config.singular) })}</span></Button>}</div>
    {error && <div className="auth-error" role="alert" style={{ marginBottom: 14 }}>{t(error)}<Button variant="ghost" size="sm" aria-label={t("Dismiss error")} onClick={() => setError("")}><X size={13} /></Button></div>}
    {section === "schedule" && <div className="workflow-toolbar"><div className="segmented-control" role="group" aria-label={t("Filter sessions")}>{["upcoming", "today", "all"].map((value) => <Button key={value} variant={scheduleFilter === value ? "default" : "ghost"} size="sm" onClick={() => setScheduleFilter(value)}>{t(value === "upcoming" ? "Upcoming" : value === "today" ? "Today" : "All sessions")}</Button>)}</div><span className="field-hint">{timezone}</span></div>}
    <section className="panel">
      <div className="panel-header resource-toolbar">
        <div><h2 className="panel-title">{filtered.length} {language === "vi" ? t(config.singular) : `${config.singular}${filtered.length === 1 ? "" : config.resource === "groups" ? "es" : "s"}`}</h2></div>
        <div className="panel-header-actions">
          <div className="relative">
            <Button type="button" variant="outline" size="sm" aria-expanded={showColumnMenu} onClick={() => setShowColumnMenu((open) => !open)}><Columns3 size={14} />{t("Columns")}</Button>
            {showColumnMenu && (
              <div className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-border bg-card p-2 shadow-lg">
                {orderedColumns.map((column, index) => (
                  <div key={column.key} className="column-menu-row">
                    <Checkbox id={`column-${config.resource}-${column.key}`} checked={!hiddenColumns.includes(column.key)} onCheckedChange={() => toggleColumn(column.key)} />
                    <label htmlFor={`column-${config.resource}-${column.key}`} className="column-menu-label">{t(column.label)}</label>
                    <div className="column-menu-move">
                      <button type="button" disabled={index === 0} onClick={() => moveColumn(column.key, -1)} aria-label={t("Move {column} up", { column: t(column.label) })}><ChevronUp size={12} /></button>
                      <button type="button" disabled={index === orderedColumns.length - 1} onClick={() => moveColumn(column.key, 1)} aria-label={t("Move {column} down", { column: t(column.label) })}><ChevronDown size={12} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {sorted.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => exportCsv()} aria-label={t("Export CSV")}><Download size={14} />{t("Export")}</Button>}
        </div>
      </div>
      <div className="section-toolbar" style={{ padding: "0 16px 14px" }}>
        <label className="search-field"><Search size={14} /><Input aria-label={t(`Search ${config.title.toLowerCase()}…`)} placeholder={t(`Search ${config.title.toLowerCase()}…`)} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
        {statusOptions.length > 0 && (
          <Select aria-label={t("Filter by status")} value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} className="w-[155px] max-sm:w-full">
            <option value="ALL">{t("All statuses")}</option>
            {statusOptions.map((status) => <option key={status} value={status}>{t(status.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()))}</option>)}
          </Select>
        )}
        <Button type="button" variant="outline" size="sm" className="filter-toggle" aria-expanded={filtersOpen} aria-controls="resource-filters" onClick={() => setFiltersOpen((open) => !open)}>
          <SlidersHorizontal size={14} />{t("Filters")}
          {secondaryFilterCount > 0 && <Badge>{secondaryFilterCount}</Badge>}
        </Button>
        {filtersOpen && (
          <div id="resource-filters" className="section-toolbar-filters">
            {(config.resource === "learners" || config.resource === "assignments" || config.resource === "lessons" || config.resource === "sessions") && (
              <Select aria-label={t("Filter by class")} value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setPage(1); }} className="w-[170px] max-sm:w-full">
                <option value="ALL">{t("All classes")}</option>
                {classOptions.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                {(config.resource === "assignments" || config.resource === "sessions") && <option value="ONE_TO_ONE">{t("One-to-one")}</option>}
                {(config.resource === "learners" || config.resource === "lessons") && <option value="NO_CLASS">{t("No class")}</option>}
              </Select>
            )}
            {(config.resource === "groups" || config.resource === "lessons") && (
              <Select aria-label={t("Filter by grade")} value={gradeFilter} onChange={(event) => { setGradeFilter(event.target.value); setPage(1); }} className="w-[160px] max-sm:w-full">
                <option value="ALL">{t("All grades")}</option>
                {gradeOptions.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
                <option value="NO_GRADE">{t("No grade")}</option>
              </Select>
            )}
            {["learners", "groups", "sessions"].includes(config.resource) && (
              <Select aria-label={t("Filter by teacher")} value={teacherFilter} onChange={(event) => { setTeacherFilter(event.target.value); setPage(1); }} className="w-[170px] max-sm:w-full">
                <option value="ALL">{t("All teachers")}</option>
                {teacherOptions.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                {config.resource !== "sessions" && <option value="UNASSIGNED">{t("Unassigned")}</option>}
              </Select>
            )}
            {["learners", "groups", "lessons"].includes(config.resource) && (
              <Select aria-label={t("Filter by level")} value={levelFilter} onChange={(event) => { setLevelFilter(event.target.value); setPage(1); }} className="w-[160px] max-sm:w-full">
                <option value="ALL">{t("All levels")}</option>
                {levelOptions.map((level) => <option key={level} value={level}>{level}</option>)}
                <option value="NO_LEVEL">{t("No level")}</option>
              </Select>
            )}
            {config.resource === "grades" && (
              <Select aria-label={t("Filter by classes")} value={sizeFilter} onChange={(event) => { setSizeFilter(event.target.value); setPage(1); }} className="w-[160px] max-sm:w-full">
                <option value="ALL">{t("All sizes")}</option>
                <option value="HAS_CLASSES">{t("Has classes")}</option>
                <option value="NO_CLASSES">{t("No classes")}</option>
              </Select>
            )}
            {config.resource === "groups" && (
              <Select aria-label={t("Filter by roster")} value={sizeFilter} onChange={(event) => { setSizeFilter(event.target.value); setPage(1); }} className="w-[160px] max-sm:w-full">
                <option value="ALL">{t("All rosters")}</option>
                <option value="HAS_STUDENTS">{t("Has students")}</option>
                <option value="NO_STUDENTS">{t("No students")}</option>
              </Select>
            )}
            {config.resource === "assignments" && (
              <Select aria-label={t("Filter by due date")} value={dueFilter} onChange={(event) => { setDueFilter(event.target.value); setPage(1); }} className="w-[160px] max-sm:w-full">
                <option value="ALL">{t("All due dates")}</option>
                <option value="OVERDUE">{t("Overdue")}</option>
                <option value="TODAY">{t("Due today")}</option>
                <option value="UPCOMING">{t("Upcoming")}</option>
                <option value="NONE">{t("No due date")}</option>
              </Select>
            )}
            {config.resource === "sessions" && (
              <Select aria-label={t("Filter by attendance")} value={attendanceFilter} onChange={(event) => { setAttendanceFilter(event.target.value); setPage(1); }} className="w-[165px] max-sm:w-full">
                <option value="ALL">{t("All attendance")}</option>
                {["NOT_MARKED", "PRESENT", "LATE", "ABSENT", "EXCUSED"].map((value) => (
                  <option key={value} value={value}>{t(value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()))}</option>
                ))}
              </Select>
            )}
            {(config.resource === "notes" || config.resource === "progress") && (
              <>
                <Select aria-label={t("Filter by student")} value={studentFilter} onChange={(event) => { setStudentFilter(event.target.value); setPage(1); }} className="w-[170px] max-sm:w-full">
                  <option value="ALL">{t("All students")}</option>
                  {studentOptions.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}
                </Select>
                <Select aria-label={t("Filter by visibility")} value={visibilityFilter} onChange={(event) => { setVisibilityFilter(event.target.value); setPage(1); }} className="w-[160px] max-sm:w-full">
                  <option value="ALL">{t("All visibility")}</option>
                  <option value="SHARED">{t("Shared")}</option>
                  <option value="PRIVATE">{t("Private")}</option>
                </Select>
              </>
            )}
          </div>
        )}
        {hasActiveFilters && (
          <div className="filter-chips">
            {search && <span className="filter-chip">{t("Search: {query}", { query: search })}<Button variant="ghost" size="sm" onClick={() => { setSearch(""); setPage(1); }} aria-label={t("Clear search")}>×</Button></span>}
            {classFilter !== "ALL" && <span className="filter-chip">{t("Class")}: {classFilter === "ONE_TO_ONE" ? t("One-to-one") : classFilter === "NO_CLASS" ? t("No class") : (classOptions.find((item) => item.id === classFilter)?.name ?? classFilter)}<Button variant="ghost" size="sm" onClick={() => { setClassFilter("ALL"); setPage(1); }} aria-label={t("Clear class filter")}>×</Button></span>}
            {gradeFilter !== "ALL" && <span className="filter-chip">{t("Grade")}: {gradeFilter === "NO_GRADE" ? t("No grade") : (gradeOptions.find((item) => item.id === gradeFilter)?.name ?? gradeFilter)}<Button variant="ghost" size="sm" onClick={() => { setGradeFilter("ALL"); setPage(1); }} aria-label={t("Clear grade filter")}>×</Button></span>}
            {teacherFilter !== "ALL" && <span className="filter-chip">{t("Teacher")}: {teacherFilter === "UNASSIGNED" ? t("Unassigned") : (teacherOptions.find((item) => item.id === teacherFilter)?.name ?? teacherFilter)}<Button variant="ghost" size="sm" onClick={() => { setTeacherFilter("ALL"); setPage(1); }} aria-label={t("Clear teacher filter")}>×</Button></span>}
            {levelFilter !== "ALL" && <span className="filter-chip">{t("Level")}: {levelFilter === "NO_LEVEL" ? t("No level") : levelFilter}<Button variant="ghost" size="sm" onClick={() => { setLevelFilter("ALL"); setPage(1); }} aria-label={t("Clear level filter")}>×</Button></span>}
            {sizeFilter !== "ALL" && <span className="filter-chip">{t(sizeFilter === "HAS_CLASSES" ? "Has classes" : sizeFilter === "NO_CLASSES" ? "No classes" : sizeFilter === "HAS_STUDENTS" ? "Has students" : "No students")}<Button variant="ghost" size="sm" onClick={() => { setSizeFilter("ALL"); setPage(1); }} aria-label={t("Clear size filter")}>×</Button></span>}
            {dueFilter !== "ALL" && <span className="filter-chip">{t("Due")}: {t(dueFilter === "OVERDUE" ? "Overdue" : dueFilter === "TODAY" ? "Due today" : dueFilter === "UPCOMING" ? "Upcoming" : "No due date")}<Button variant="ghost" size="sm" onClick={() => { setDueFilter("ALL"); setPage(1); }} aria-label={t("Clear due filter")}>×</Button></span>}
            {attendanceFilter !== "ALL" && <span className="filter-chip">{t("Attendance")}: {t(attendanceFilter.replaceAll("_", " ").toLowerCase())}<Button variant="ghost" size="sm" onClick={() => { setAttendanceFilter("ALL"); setPage(1); }} aria-label={t("Clear attendance filter")}>×</Button></span>}
            {studentFilter !== "ALL" && <span className="filter-chip">{t("Student")}: {studentOptions.find((item) => item.id === studentFilter)?.name ?? studentFilter}<Button variant="ghost" size="sm" onClick={() => { setStudentFilter("ALL"); setPage(1); }} aria-label={t("Clear student filter")}>×</Button></span>}
            {visibilityFilter !== "ALL" && <span className="filter-chip">{t("Visibility")}: {t(visibilityFilter === "SHARED" ? "Shared" : "Private")}<Button variant="ghost" size="sm" onClick={() => { setVisibilityFilter("ALL"); setPage(1); }} aria-label={t("Clear visibility filter")}>×</Button></span>}
            {statusFilter !== "ALL" && <span className="filter-chip">{t("Status: {status}", { status: t(statusFilter.replaceAll("_", " ").toLowerCase()) })}<Button variant="ghost" size="sm" onClick={() => { setStatusFilter("ALL"); setPage(1); }} aria-label={t("Clear status filter")}>×</Button></span>}
            {section === "schedule" && scheduleFilter !== "upcoming" && <span className="filter-chip">{t(scheduleFilter === "today" ? "Filter: today" : "Filter: all sessions")}<Button variant="ghost" size="sm" onClick={() => { setScheduleFilter("upcoming"); setPage(1); }} aria-label={t("Clear filter")}>×</Button></span>}
            <Button variant="ghost" size="sm" onClick={() => clearFilters(false)}>{t("Clear filters")}</Button>
          </div>
        )}
      </div>
      {selectedIds.length > 0 && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm" role="region" aria-label={t("Bulk actions")}>
          <div className="flex flex-wrap items-center gap-2">
            <strong>{t("{count} selected", { count: selectedIds.length })}</strong>
            {sorted.length > paginated.length && selectedIds.length < sorted.length && (
              <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelectedIds(sorted.map((row) => String(row.id)))}>
                {t("Select all {count}", { count: sorted.length })}
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelectedIds([])}>{t("Clear")}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={bulkBusy || selectedRows.length === 0} onClick={() => exportCsv(selectedRows)}>
              <Download size={13} />{t("Export")}
            </Button>
            {config.resource === "learners" && (
              <Button type="button" variant="secondary" size="sm" disabled={bulkBusy} onClick={() => router.push(`/messages?learners=${selectedIds.join(",")}`)}>
                <MessageSquare size={13} />{t("Message")}
              </Button>
            )}
            {config.resource === "assignments" && (
              <>
                {selectedRows.some((row) => row.status !== "COMPLETED") && (
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatch({ status: "COMPLETED", completedAt: new Date().toISOString() })}>
                    <Check size={13} />{t("Complete")}
                  </Button>
                )}
                {selectedRows.some((row) => row.status === "COMPLETED") && (
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatch({ status: "ASSIGNED", completedAt: null })}>
                    {t("Reopen")}
                  </Button>
                )}
              </>
            )}
            {manager && ["learners", "groups", "grades", "lessons"].includes(config.resource) && (
              <>
                {selectedRows.some((row) => row.status !== "ARCHIVED") && (
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatch({ status: "ARCHIVED" })}>
                    <Archive size={13} />{t("Archive")}
                  </Button>
                )}
                {selectedRows.some((row) => row.status === "ARCHIVED") && (
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatch({ status: "ACTIVE" })}>
                    <ArchiveRestore size={13} />{t("Restore")}
                  </Button>
                )}
              </>
            )}
            {manager && config.resource === "sessions" && (
              <>
                {selectedRows.some((row) => row.status !== "COMPLETED") && (
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => void bulkPatch({ status: "COMPLETED" })}>
                    <Check size={13} />{t("Complete")}
                  </Button>
                )}
                {selectedRows.some((row) => row.status !== "CANCELLED") && (
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy} onClick={() => { setBulkCancelReason(""); setBulkCancelOpen(true); }}>
                    {t("Cancel")}
                  </Button>
                )}
              </>
            )}
            {manager && config.resource === "learners" && (
              <>
                <div className="flex items-center gap-1.5 max-sm:w-full">
                  <Select aria-label={t("Add selected to class")} value={bulkGroupId} onChange={(event) => setBulkGroupId(event.target.value)} className="h-9 w-[150px] max-sm:flex-1">
                    <option value="">{t("Class…")}</option>
                    {classOptions.filter((group) => group.status !== "ARCHIVED").map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </Select>
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy || !bulkGroupId} onClick={() => void bulkAddToClass()}>{t("Add")}</Button>
                </div>
                <div className="flex items-center gap-1.5 max-sm:w-full">
                  <Select aria-label={t("Assign teacher to selected")} value={bulkTeacherId} onChange={(event) => setBulkTeacherId(event.target.value)} className="h-9 w-[155px] max-sm:flex-1">
                    <option value="">{t("Teacher…")}</option>
                    <option value="__UNASSIGNED__">{t("Unassigned")}</option>
                    {teacherOptions.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                  </Select>
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy || !bulkTeacherId} onClick={() => { const next = bulkTeacherId === "__UNASSIGNED__" ? null : bulkTeacherId; setBulkTeacherId(""); void bulkPatch({ assignedTeacherId: next }); }}>{t("Assign")}</Button>
                </div>
              </>
            )}
            {manager && config.resource === "groups" && (
              <>
                <div className="flex items-center gap-1.5 max-sm:w-full">
                  <Select aria-label={t("Assign teacher to selected")} value={bulkTeacherId} onChange={(event) => setBulkTeacherId(event.target.value)} className="h-9 w-[155px] max-sm:flex-1">
                    <option value="">{t("Teacher…")}</option>
                    <option value="__UNASSIGNED__">{t("Unassigned")}</option>
                    {teacherOptions.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                  </Select>
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy || !bulkTeacherId} onClick={() => { const next = bulkTeacherId === "__UNASSIGNED__" ? null : bulkTeacherId; setBulkTeacherId(""); void bulkPatch({ mainTeacherId: next }); }}>{t("Assign")}</Button>
                </div>
                <div className="flex items-center gap-1.5 max-sm:w-full">
                  <Select aria-label={t("Assign grade to selected")} value={bulkGradeId} onChange={(event) => setBulkGradeId(event.target.value)} className="h-9 w-[145px] max-sm:flex-1">
                    <option value="">{t("Grade…")}</option>
                    <option value="__NONE__">{t("No grade")}</option>
                    {gradeOptions.filter((grade) => grade.status !== "ARCHIVED").map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
                  </Select>
                  <Button type="button" variant="outline" size="sm" disabled={bulkBusy || !bulkGradeId} onClick={() => { const next = bulkGradeId === "__NONE__" ? null : bulkGradeId; setBulkGradeId(""); void bulkPatch({ gradeId: next }); }}>{t("Assign")}</Button>
                </div>
              </>
            )}
            {manager && (
              <Button type="button" variant="destructive" size="sm" disabled={bulkBusy} onClick={() => void bulkDelete()}>
                <Trash2 size={13} />{t("Delete")}
              </Button>
            )}
          </div>
        </div>
      )}
      {loading ? (
        <div className="p-4 space-y-3" aria-busy="true" aria-label={t("Loading your workspace…")}>
          {[0, 1, 2, 3, 4].map((row) => <div key={row} className="h-10 w-full animate-pulse rounded-md bg-muted" />)}
        </div>
      ) : error && rows.length === 0 ? (
        <div className="empty-state">
          <div className="empty-title">{t("Could not load records")}</div>
          <div className="empty-copy">{t(error)}</div>
          <Button type="button" variant="outline" onClick={() => void load()}>{t("Try again")}</Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon"><config.icon size={19} /></div>
          <div className="empty-title">{hasActiveFilters || rows.length ? t("No matching records") : t(`No ${config.title.toLowerCase()} yet`)}</div>
          {(hasActiveFilters || rows.length > 0) && <div className="empty-copy">{t("Try another search or filter.")}</div>}
          {!(hasActiveFilters || rows.length > 0) && canCreate && <Button onClick={() => { setEditing(null); setCreating(true); }}><Plus size={14} /> <span>{t("Add {item}", { item: t(config.singular) })}</span></Button>}
          {(hasActiveFilters || rows.length > 0) && <Button variant="ghost" onClick={() => clearFilters(true)}>{t("Clear filters")}</Button>}
        </div>
      ) : (
        <>
          <div className="table-wrap resource-table-wrap"><Table>
            <TableHeader>
              <tr>
                <TableHead className="w-10"><Checkbox aria-label={t("Select all rows")} checked={paginated.length > 0 && paginated.every((row) => selectedIds.includes(String(row.id)))} onCheckedChange={(checked) => setSelectedIds(checked ? paginated.map((row) => String(row.id)) : [])} /></TableHead>
                {visibleColumns.map((column) => {
                  const active = sortKey === column.key;
                  return (
                    <TableHead key={column.key} aria-sort={active ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
                      <Button type="button" variant="ghost" size="sm" className="sortable-header" onClick={() => void toggleSort(column.key)}>
                        {t(column.label)}
                        {active && (sortDirection === "asc" ? <span className="sort-indicator">▲</span> : <span className="sort-indicator">▼</span>)}
                      </Button>
                    </TableHead>
                  );
                })}
                <TableHead aria-label={t("Actions")} />
              </tr>
            </TableHeader>
            <TableBody>{paginated.map((row) => <TableRow key={String(row.id)}>
              <TableCell><Checkbox aria-label={t("Select row")} checked={selectedIds.includes(String(row.id))} onCheckedChange={(checked) => setSelectedIds((current) => checked ? [...current, String(row.id)] : current.filter((id) => id !== String(row.id)))} /></TableCell>
              {visibleColumns.map((column, index) => <TableCell key={column.key}>
                {index === 0 && (config.resource === "learners" || config.resource === "groups" || config.resource === "grades") ? (
                  <div className="person-cell"><div className="person-avatar">{initials(valueAt(row, column.key, language, t, timezone))}</div><div><div className="person-name">{config.resource === "learners" ? <Link className="text-link" href={`/students/${row.id}`}>{valueAt(row, column.key, language, t, timezone)}</Link> : config.resource === "groups" ? <Link className="text-link" href={`/classes/${row.id}`}>{valueAt(row, column.key, language, t, timezone)}</Link> : <Link className="text-link" href={`/grades/${row.id}`}>{valueAt(row, column.key, language, t, timezone)}</Link>}</div>{showSubline && <div className="person-sub">{config.resource === "learners" ? valueAt(row, "email", language, t, timezone) : config.resource === "grades" ? (rowCount(row, "classes") ? t("{count} classes", { count: rowCount(row, "classes") }) : t("No classes yet")) : rowCount(row, "learners") ? t(rowCount(row, "learners") === 1 ? "{count} student" : "{count} students", { count: rowCount(row, "learners") }) : t("No students yet")}</div>}</div></div>
                ) : column.key === "learner.name" && row.group ? (
                  <Link className="text-link" href={`/classes/${String((row.group as JsonRow).id)}`}>{String((row.group as JsonRow).name ?? t("Class"))}</Link>
                ) : column.key === "learner.name" && row.learner ? (
                  <Link className="text-link" href={`/students/${String((row.learner as JsonRow).id)}`}>{String((row.learner as JsonRow).name)}</Link>
                ) : column.key === "grade.name" && row.grade ? (
                  <Link className="text-link" href={`/grades/${String((row.grade as JsonRow).id)}`}>{String((row.grade as JsonRow).name)}</Link>
                ) : column.key === "group.name" && row.group ? (
                  <Link className="text-link" href={`/classes/${String((row.group as JsonRow).id)}`}>{String((row.group as JsonRow).name)}</Link>
                ) : column.key === "session.title" && row.session ? (
                  <Link className="text-link" href={`/sessions/${String((row.session as JsonRow).id)}`}>{String((row.session as JsonRow).title)}</Link>
                ) : config.resource === "sessions" && (index === 0 || column.key === "title") ? (
                  <Link className="text-link font-medium" href={`/sessions/${row.id}`}>{valueAt(row, column.key, language, t, timezone)}</Link>
                ) : (index === 0 || (config.resource === "progress" && column.key === "subject")) ? (
                  <button type="button" className="text-link text-left font-medium" onClick={() => setViewing(row)}>{valueAt(row, column.key, language, t, timezone)}</button>
                ) : column.key === "status" || column.key === "attendance" ? (
                  badgeFor(row, column.key)
                ) : <span>{valueAt(row, column.key, language, t, timezone)}</span>}
              </TableCell>)}
              <TableCell><div style={{ display: "flex", justifyContent: "flex-end", gap: 3 }}>{rowActions(row)}</div></TableCell>
            </TableRow>)}</TableBody>
          </Table></div>
          <div className="mobile-records">
            {paginated.map((row) => {
              const primary = primaryValue(row);
              const secondary = secondaryValue(row);
              const href = primaryHref(row);
              const isPerson = config.resource === "learners" || config.resource === "groups" || config.resource === "grades";
              const badgeKey = ["attendance", "status"].find((key) => visibleColumns.some((column) => column.key === key) && row[key]);
              return <article className="mobile-record" key={String(row.id)}>
                <div className="mobile-record-head">
                  <Checkbox aria-label={t("Select row")} checked={selectedIds.includes(String(row.id))} onCheckedChange={(checked) => setSelectedIds((current) => checked ? [...current, String(row.id)] : current.filter((id) => id !== String(row.id)))} />
                  {isPerson ? <div className="person-avatar">{initials(primary)}</div> : <div className="record-icon" aria-hidden="true"><ResourceIcon size={16} /></div>}
                  <div className="mobile-record-copy">
                    {href ? <Link className="mobile-record-title" href={href}>{primary}</Link> : <button type="button" className="mobile-record-title" onClick={() => setViewing(row)}>{primary}</button>}
                    {secondary && <span className="mobile-record-sub">{secondary}</span>}
                  </div>
                  {badgeKey ? badgeFor(row, badgeKey) : null}
                </div>
                <div className="mobile-record-actions">{rowActions(row)}</div>
              </article>;
            })}
          </div>
          {sorted.length > 0 && (
            <div className="pagination-controls" style={{ padding: "0 16px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div className="pagination-info">{t("{start}-{end} of {total} {item}", { start: (page - 1) * pageSize + 1, end: Math.min(page * pageSize, sorted.length), total: sorted.length, item: language === "vi" ? t(config.singular) : `${t(config.singular)}${sorted.length === 1 ? "" : config.resource === "groups" ? "es" : "s"}` })}</div>
              <div className="pagination-actions" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Select aria-label={t("Rows per page")} value={String(pageSize)} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="w-[84px]">
                  <option value="10">10</option>
                  <option value="20">20</option>
                  <option value="50">50</option>
                </Select>
                <Button variant="ghost" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label={t("Previous page")}><ChevronLeft size={13} /></Button>
                <span className="pagination-page">{page}</span>
                <Button variant="ghost" size="sm" disabled={page * pageSize >= sorted.length} onClick={() => setPage(page + 1)} aria-label={t("Next page")}><ChevronRight size={13} /></Button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
    {viewing && (
      <RecordDetails
        config={editorConfig}
        row={viewing}
        lookups={lookups}
        onClose={() => setViewing(null)}
        onEdit={(manager || ["sessions", "notes", "progress"].includes(config.resource)) ? () => { const target = viewing; setViewing(null); setEditing(target); setCreating(true); } : undefined}
      />
    )}
    {rosterGroup && <GroupRosterDialog group={rosterGroup} onClose={() => setRosterGroup(null)} onChanged={() => void load()} />}
    {creating && <RecordModal config={editorConfig} row={editing} lookups={lookups} onClose={() => setCreating(false)} onSaved={async () => { setCreating(false); await load(); setToast("saved"); setTimeout(() => setToast(null), TOAST_DELAY_MS); }} />}
    {toast && <div className="toast" role="status">{t(toast === "deleted" ? "{item} deleted." : toast === "updated" ? "Changes saved." : "{item} saved.", { item: t(config.singular) })}</div>}
    {bulkCancelOpen && <DialogShell labelledBy="bulk-cancel-heading" description={t("Add a reason for cancelling the selected sessions.")} onClose={() => setBulkCancelOpen(false)}>
      <header className="modal-head"><div><h2 id="bulk-cancel-heading">{t("Cancel selected sessions")}</h2></div><Button variant="ghost" size="sm" onClick={() => setBulkCancelOpen(false)} aria-label={t("Close")}><X size={17} /></Button></header>
      <form className="modal-body" onSubmit={(event) => { event.preventDefault(); const reason = bulkCancelReason.trim(); if (!reason) return; setBulkCancelOpen(false); setBulkCancelReason(""); void bulkPatch({ status: "CANCELLED", reason }); }}>
        <div className="field"><Label htmlFor="bulk-cancel-reason">{t("Reason")} *</Label><Input id="bulk-cancel-reason" autoFocus value={bulkCancelReason} onChange={(event) => setBulkCancelReason(event.target.value)} required maxLength={500} /></div>
        <div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setBulkCancelOpen(false)}>{t("Keep sessions")}</Button><Button type="submit" variant="destructive" loading={bulkBusy}>{t("Cancel sessions")}</Button></div>
      </form>
    </DialogShell>}
  </main>;
}

function RecordDetails({ config, row, lookups, onClose, onEdit }: { config: Config; row: JsonRow; lookups: Record<string, JsonRow[]>; onClose: () => void; onEdit?: () => void }) {
  const { language, t } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  function detail(field: Field) {
    if (field.kind === "datetime-local" && row[field.name]) return new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(String(row[field.name])));
    if (field.kind === "date" && row[field.name]) return formatMediumDate(String(row[field.name]), language, "UTC");
    const relations: Record<string, string> = { learnerId: "learner", groupId: "group", gradeId: "grade", sessionId: "session", teacherId: "teacher", mainTeacherId: "mainTeacher", assignedTeacherId: "assignedTeacher" };
    const relation = relations[field.name];
    if (relation) {
      const record = row[relation] as JsonRow | undefined;
      const endpoint = field.name === "learnerId" ? "learners" : field.name === "groupId" ? "groups" : field.name === "gradeId" ? "grades" : field.name === "sessionId" ? "sessions" : "team";
      const match = lookups[endpoint]?.find((item) => item.id === row[field.name]);
      const label = record?.name ? String(record.name) : record?.title ? String(record.title) : String(match?.name ?? match?.title ?? "—");
      if (label === "—") return label;
      if (field.name === "learnerId" && row.learnerId) return <Link href={`/students/${String(row.learnerId)}`} className="text-link">{label}</Link>;
      if (field.name === "groupId" && row.groupId) return <Link href={`/classes/${String(row.groupId)}`} className="text-link">{label}</Link>;
      if (field.name === "gradeId" && row.gradeId) return <Link href={`/grades/${String(row.gradeId)}`} className="text-link">{label}</Link>;
      if (field.name === "sessionId" && row.sessionId) return <Link href={`/sessions/${String(row.sessionId)}`} className="text-link">{label}</Link>;
      return label;
    }
    return valueAt(row, field.name, language, t, timezone);
  }
  return <DialogShell labelledBy="record-details-heading" onClose={onClose}><header className="modal-head"><h2 id="record-details-heading">{t("View details")} · {t(config.singular)}</h2><Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close")}><X size={17} /></Button></header><div className="modal-body"><dl className="form-grid">{config.fields.map((field) => <div className={`field ${field.full ? "full" : ""}`} key={field.name}><dt>{t(field.label)}</dt><dd style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail(field)}</dd></div>)}</dl>{onEdit && <div className="modal-actions"><Button type="button" variant="outline" size="sm" onClick={onEdit}><Pencil size={13} />{t("Edit")}</Button></div>}</div></DialogShell>;
}

function RecordModal({ config, row, lookups, onClose, onSaved }: { config: Config; row: JsonRow | null; lookups: Record<string, JsonRow[]>; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const { timezone } = useWorkspaceFormat();
  const [form, setForm] = useState<JsonRow>(() => {
    const initial: JsonRow = { ...(row ?? {}) };
    if (!row) for (const field of config.fields) if (field.options?.length) initial[field.name] = field.options[0].value;
    for (const field of config.fields) if (field.kind === "datetime-local" && (typeof initial[field.name] === "string" || initial[field.name] instanceof Date)) initial[field.name] = centerLocalValue(initial[field.name] as string | Date, timezone);
    for (const field of config.fields) if (field.kind === "date" && (typeof initial[field.name] === "string" || initial[field.name] instanceof Date)) initial[field.name] = new Date(initial[field.name] as string | Date).toISOString().slice(0, 10);
    if (config.resource === "sessions") { initial.learnerId ??= ""; initial.groupId ??= ""; }
    if (config.resource === "assignments") { initial.learnerId ??= ""; initial.groupId ??= ""; }
    return initial;
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [targetType, setTargetType] = useState(row ? (row.groupId ? "groupId" : "learnerId") : config.resource === "assignments" ? "groupId" : "learnerId");
  const hasTarget = config.resource === "sessions" || config.resource === "assignments";
  const visibleFields = config.fields.filter((field) => {
    if (config.resource === "learners" && row && field.name === "groupId") return false;
    return !hasTarget || !["learnerId", "groupId"].includes(field.name) || field.name === targetType;
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const values = hasTarget ? { ...form, [targetType === "learnerId" ? "groupId" : "learnerId"]: null } : form;
      const payload = recordPayload(config.resource, values, config.fields, Boolean(row), timezone);
      if (hasTarget && !payload[targetType]) throw new Error("Choose a student or class.");
      if (config.resource === "sessions" && new Date(String(payload.endsAt)) <= new Date(String(payload.startsAt))) throw new Error("End time must be after start time.");
      if (config.resource === "groups" && payload.startDate && payload.endDate && new Date(String(payload.endDate)) < new Date(String(payload.startDate))) throw new Error("Class end date must be on or after the start date.");
      const response = await fetch(`/api/v1/${apiResource(config.resource)}${row ? `/${row.id}` : ""}`, { method: row ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save this record.");
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this record."); }
    finally { setBusy(false); }
  }
  function options(field: Field) {
    if (field.name === "learnerId") return (lookups.learners ?? []).map((item) => ({ value: String(item.id), label: String(item.name) }));
    if (field.name === "groupId") return (lookups.groups ?? []).map((item) => ({ value: String(item.id), label: String(item.name) }));
    if (field.name === "gradeId") return (lookups.grades ?? []).map((item) => ({ value: String(item.id), label: String(item.name) }));
    if (field.name === "sessionId") return (lookups.sessions ?? []).map((item) => ({ value: String(item.id), label: String(item.title) }));
    if (field.name === "assignedTeacherId") return (lookups.team ?? []).map((item) => ({ value: String(item.id), label: String(item.name) }));
    if (field.name === "teacherId" || field.name === "mainTeacherId") return (lookups.team ?? []).map((item) => ({ value: String(item.id), label: String(item.name) }));
    return field.options ?? [];
  }
  return <DialogShell labelledBy="record-heading" onClose={onClose}><header className="modal-head"><div><h2 id="record-heading">{t(row ? "Update" : "Add")} {t(config.singular)}</h2></div><Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close")}><X size={17} /></Button></header><form onSubmit={submit} className="modal-body">{hasTarget && <fieldset className="target-choice"><legend>{t("Who is this for?")}</legend><div className="segmented-control">{(config.resource === "assignments" ? ["groupId", "learnerId"] : ["learnerId", "groupId"]).map((value) => <Button key={value} type="button" variant={targetType === value ? "default" : "ghost"} size="sm" onClick={() => setTargetType(value)}>{t(value === "learnerId" ? "One student" : "Whole class")}</Button>)}</div></fieldset>}{config.resource === "sessions" && <p className="field-hint">{t("Timezone")}: {timezone}</p>}<div className="form-grid">{visibleFields.map((field) => <div className={`field ${field.full ? "full" : ""}`} key={field.name}><Label htmlFor={field.name}>{t(field.label)}{field.required || (hasTarget && field.name === targetType) ? " *" : ""}</Label>{field.kind === "textarea" ? <Textarea id={field.name} value={String(form[field.name] ?? "")} onChange={(event) => setForm({ ...form, [field.name]: event.target.value })} required={field.required || (hasTarget && field.name === targetType)} /> : field.kind === "select" ? <Select id={field.name} value={String(form[field.name] ?? "")} onChange={(event) => setForm({ ...form, [field.name]: event.target.value })} required={field.required || (hasTarget && field.name === targetType)}><option value="">{t("Choose {item}…", { item: t(field.label.toLowerCase()) })}</option>{options(field).map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}</Select> : <Input id={field.name} type={field.kind ?? "text"} step={field.kind === "number" ? "any" : undefined} value={String(form[field.name] ?? "")} onChange={(event) => setForm({ ...form, [field.name]: event.target.value })} required={field.required || (hasTarget && field.name === targetType)} />}{field.kind === "select" && !field.options && options(field).length === 0 && <p className="field-hint">{t("No options available yet.")} <Link href={field.name === "gradeId" ? "/grades" : field.name === "groupId" ? "/classes" : field.name === "learnerId" ? "/students" : "/team"}>{t(field.name === "gradeId" ? "Set up grades" : field.name === "groupId" ? "Set up classes" : field.name === "learnerId" ? "Check students" : "Check team")}</Link></p>}</div>)}</div>{error && <p className="form-error" role="alert" style={{ marginTop: 12 }}>{t(error)}</p>}<div className="modal-actions"><Button type="button" variant="ghost" size="sm" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy}>{busy ? t("Saving…") : row ? t("Save changes") : t("Add")}</Button></div></form></DialogShell>;
}

function GroupRosterDialog({ group, onClose, onChanged }: { group: JsonRow; onClose: () => void; onChanged: () => void }) {
  const { t } = useLanguage();
  const [learners, setLearners] = useState<JsonRow[]>([]);
  const [available, setAvailable] = useState<JsonRow[]>([]);
  const [learnerId, setLearnerId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [groupResponse, learnersResponse] = await Promise.all([fetch(`/api/v1/classes/${group.id}/students`), fetch("/api/v1/students")]);
    const [groupResult, learnersResult] = await Promise.all([groupResponse.json(), learnersResponse.json()]);
      if (!groupResponse.ok) throw new Error(groupResult.error ?? "Could not load class roster.");
      if (!learnersResponse.ok) throw new Error(learnersResult.error ?? "Could not load students.");
    setLearners(groupResult.data);
    setAvailable(learnersResult.data.filter((learner: JsonRow) => !groupResult.data.some((member: JsonRow) => member.id === learner.id)));
  }, [group.id]);
  useEffect(() => { void Promise.resolve().then(load).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load class roster.")); }, [load]);
  async function addLearner() {
    if (!learnerId) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/classes/${group.id}/students`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ learnerId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not add student.");
      setLearnerId(""); await load(); onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add student."); }
    finally { setBusy(false); }
  }
  async function removeLearner(id: string) {
    const response = await fetch(`/api/v1/classes/${group.id}/students?learnerId=${encodeURIComponent(id)}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not remove student."); else { await load(); onChanged(); }
  }
  return <DialogShell labelledBy="roster-heading" description={t("Add students who belong to this class.")} onClose={onClose}><header className="modal-head"><div><h2 id="roster-heading">{String(group.name)} · {t("Class roster")}</h2></div><Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close")}><X size={17} /></Button></header><div className="modal-body"><div className="field"><Label htmlFor="roster-learner">{t("Add a student")}</Label><div style={{ display: "flex", gap: 8 }}><Select id="roster-learner" value={learnerId} onChange={(event) => setLearnerId(event.target.value)}><option value="">{t("Choose a student…")}</option>{available.map((learner) => <option key={String(learner.id)} value={String(learner.id)}>{String(learner.name)}</option>)}</Select><Button type="button" disabled={busy || !learnerId} onClick={() => void addLearner()}><Plus size={14} /> {t("Add")}</Button></div></div>{error && <p className="form-error" style={{ marginTop: 10 }}>{t(error)}</p>}<div style={{ marginTop: 18 }}><div className="panel-title" style={{ marginBottom: 8 }}>{t("Current students · {count}", { count: learners.length })}</div>{learners.length ? learners.map((learner) => <div className="team-row" key={String(learner.id)} style={{ paddingLeft: 0, paddingRight: 0 }}><div className="person-avatar">{initials(String(learner.name))}</div><div className="team-info"><strong>{String(learner.name)}</strong><span>{String(learner.level ?? t("Level not set"))}</span></div><Button variant="ghost" size="sm" aria-label={t("Remove {name} from class", { name: String(learner.name) })} onClick={() => void removeLearner(String(learner.id))}><Trash2 size={13} /></Button></div>) : <p className="panel-subtitle">{t("No students yet")}</p>}</div></div></DialogShell>;
}

function TeamPage({ role }: { role: string }) {
  const { t } = useLanguage();
  const { confirm } = useConfirmDialog();
  const [team, setTeam] = useState<JsonRow[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberRoleFilter, setMemberRoleFilter] = useState("ALL");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("TEACHER");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const manager = role === "OWNER" || role === "MANAGER";
  const load = useCallback(async () => {
    const response = await fetch("/api/v1/team", { cache: "no-store" });
    const result = await response.json();
    if (response.ok) setTeam(result.data);
    else setError(result.error ?? "Could not load your team.");
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/v1/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, role: inviteRole }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not send invitation.");
      setMessage(email); setEmail("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not send invitation."); }
    finally { setBusy(false); }
  }
  async function changeRole(userId: string, nextRole: string) {
    const response = await fetch(`/api/v1/team/${userId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: nextRole }) });
    const result = await response.json();
    if (!response.ok) setError(result.error ?? "Could not update this role."); else await load();
  }
  async function remove(userId: string, name: string) {
    if (!(await confirm({ description: t("Remove {name} from the center?", { name }), confirmLabel: t("Remove") }))) return;
    const response = await fetch(`/api/v1/team/${userId}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) setError(result.error ?? "Could not remove this team member."); else await load();
  }
  return <main className="page-content"><div className="page-heading"><div><div className="eyebrow">{t("Center workspace")}</div><h1>{t("Your teaching team")}</h1></div></div>
    {error && <div role="alert" className="auth-error" style={{ marginBottom: 14 }}>{t(error)}</div>}{message && <div role="status" className="transfer-notice" style={{ marginBottom: 14 }}>{t("Invitation sent to {email}.", { email: message })}</div>}
    <div className="dashboard-grid" style={{ gridTemplateColumns: "minmax(0,1.3fr) minmax(270px,.7fr)" }}><section className="panel"><div className="panel-header"><div><h2 className="panel-title">{t("Center members")}</h2></div><Badge>{t(team.length === 1 ? "{count} member" : "{count} members", { count: team.length })}</Badge></div><div className="section-toolbar" style={{ padding: "0 16px 12px" }}><label className="search-field"><Search size={14} /><Input aria-label={t("Search team members")} placeholder={t("Search members…")} value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} /></label><Select aria-label={t("Filter by role")} value={memberRoleFilter} onChange={(event) => setMemberRoleFilter(event.target.value)} className="w-[140px]"><option value="ALL">{t("All roles")}</option><option value="OWNER">{t("Owner")}</option><option value="MANAGER">{t("Manager")}</option><option value="TEACHER">{t("Teacher")}</option></Select></div>{team.filter((member) => { const memberRole = String(member.role ?? "TEACHER"); if (memberRoleFilter !== "ALL" && memberRole !== memberRoleFilter) return false; if (!memberSearch.trim()) return true; const user = (member.user ?? {}) as JsonRow; const query = memberSearch.toLowerCase(); return String(user.name ?? "").toLowerCase().includes(query) || String(user.email ?? "").toLowerCase().includes(query); }).map((member) => { const user = (member.user ?? {}) as JsonRow; const userId = String(user.id ?? ""); const userName = String(user.name ?? t("Team member")); const userEmail = String(user.email ?? ""); const memberRole = String(member.role ?? "TEACHER"); return <div className="team-row" key={String(member.id)}><div className="profile-avatar">{initials(userName)}</div><div className="team-info"><strong>{userName}</strong><span>{userEmail}</span></div>{memberRole === "OWNER" ? <Badge>{t("Owner")}</Badge> : manager ? <><Select aria-label={t("Role for {name}", { name: userName })} value={memberRole} onChange={(event) => void changeRole(userId, event.target.value)}><option value="MANAGER">{t("Manager")}</option><option value="TEACHER">{t("Teacher")}</option></Select><Button variant="ghost" size="sm" aria-label={t("Remove {name}", { name: userName })} onClick={() => void remove(userId, userName)}><Trash2 size={13} /></Button></> : <Badge variant="secondary">{t(memberRole.toLowerCase())}</Badge>}</div>; })}</section>
      {manager ? <section className="panel"><div className="panel-header"><div><div className="panel-title">{t("Invite a colleague")}</div><p className="panel-subtitle">{t("They’ll get a secure link that expires in seven days.")}</p></div><UserPlus size={17} color="var(--green)" /></div><form onSubmit={invite} className="message-form"><div className="form-grid"><div className="field full"><Label htmlFor="invite-email">{t("Email address")}</Label><Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder={t("colleague@example.com")} /></div><div className="field full"><Label htmlFor="invite-role">{t("Role")}</Label><Select id="invite-role" value={inviteRole} onChange={(event) => setInviteRole(event.target.value)}><option value="TEACHER">{t("Teacher")}</option><option value="MANAGER">{t("Manager")}</option></Select></div></div><div className="form-actions"><Button type="submit" loading={busy}><Send size={13} />{busy ? t("Sending…") : t("Send invitation")}</Button></div></form></section> : <section className="panel settings-card"><h3>{t("Working together")}</h3></section>}</div>
  </main>;
}

function SettingsPage() {
  const { t } = useLanguage();
  const [center, setCenter] = useState<JsonRow | null>(null);
  useEffect(() => { fetch("/api/v1/setup").then((response) => response.json()).then((result) => setCenter(result.center)).catch(() => undefined); }, []);
  return <main className="page-content"><div className="page-heading"><div><div className="eyebrow">{t("Center workspace")}</div><h1>{t("Center settings")}</h1></div></div><section className="panel settings-card" style={{ maxWidth: 620 }}><h3>{t("Workspace details")}</h3><div className="settings-line"><span>{t("Center name")}</span><strong>{String(center?.name ?? t("Loading…"))}</strong></div><div className="settings-line"><span>{t("Default timezone")}</span><strong>{String(center?.timezone ?? "Asia/Ho_Chi_Minh")}</strong></div><div className="settings-line"><span>{t("Access model")}</span><strong>{t("Shared center")}</strong></div><div className="settings-line"><span>{t("Teaching records")}</span><strong>{t("Private to your center")}</strong></div></section></main>;
}
