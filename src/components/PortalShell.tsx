"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ArrowRightLeft,
  BookOpenCheck,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  CircleUserRound,
  Files,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  NotebookPen,
  ReceiptText,
  Search,
  Settings2,
  Sun,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { LanguageSelect, useLanguage } from "@/components/LanguageProvider";
import { formatShortDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { DialogShell } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast-provider";

const nav = [
  { href: "/dashboard", label: "Today", icon: LayoutDashboard, keywords: "home overview dashboard" },
  { href: "/timetable", label: "Timetable", icon: CalendarDays, keywords: "schedule calendar sessions" },
  { href: "/classes", label: "Classes", icon: UsersRound, keywords: "groups cohorts" },
  { href: "/students", label: "Students", icon: GraduationCap, keywords: "learners profiles" },
  { href: "/fees", label: "Fees", icon: ReceiptText, keywords: "payments charges credits" },
  { href: "/messages", label: "Messages", icon: MessageSquare, keywords: "parents email updates" },
  { href: "/settings", label: "Center settings", icon: Settings2, keywords: "center timezone currency workspace" },
  { href: "/account", label: "Account", icon: CircleUserRound, keywords: "profile password 2fa security" },
  { href: "/grades", label: "Grade labels", icon: GraduationCap, keywords: "levels" },
  { href: "/lessons", label: "Lesson library", icon: NotebookPen, keywords: "plans templates" },
  { href: "/library", label: "Materials library", icon: Files, keywords: "documents files pdf" },
  { href: "/notes", label: "Session notes", icon: NotebookPen, keywords: "observations" },
  { href: "/homework", label: "Homework", icon: ClipboardList, keywords: "assignments" },
  { href: "/progress", label: "Progress", icon: ChartNoAxesColumnIncreasing, keywords: "scores milestones" },
  { href: "/transfers", label: "Transfers", icon: ArrowRightLeft, keywords: "handoff classes" },
  { href: "/team", label: "Team and invitations", icon: Users, keywords: "staff invite roles" },
];

type Props = { children: React.ReactNode; userName: string; centerName: string; centerMode?: string; role: string; timezone: string };

const THEME_EVENT = "classman-theme-change";
const subscribeToTheme = (callback: () => void) => {
  window.addEventListener(THEME_EVENT, callback);
  return () => window.removeEventListener(THEME_EVENT, callback);
};
const getThemeSnapshot = (): "light" | "dark" =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export function PortalShell({ children, userName, centerName, centerMode, role, timezone }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpQuery, setJumpQuery] = useState("");
  const [jumpRecords, setJumpRecords] = useState<{ students: { id: string; name: string }[]; classes: { id: string; name: string }[] }>({ students: [], classes: [] });
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, () => "light");
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isManager = role === "OWNER" || role === "MANAGER";
  const isDetailRoute = pathname.startsWith("/students/") || pathname.startsWith("/classes/") || pathname.startsWith("/sessions/") || pathname.startsWith("/grades/");
  const matchedNav =
    nav.find((item) => item.href === pathname)
    ?? (pathname.startsWith("/students/") ? nav.find((item) => item.href === "/students")
      : pathname.startsWith("/classes/") ? nav.find((item) => item.href === "/classes")
      : pathname.startsWith("/sessions/") ? nav.find((item) => item.href === "/timetable")
      : pathname.startsWith("/grades/") ? nav.find((item) => item.href === "/grades")
      : undefined);
  const page = t(matchedNav?.label ?? "Workspace");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setJumpQuery("");
        setJumpOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!jumpOpen || (jumpRecords.students.length > 0 || jumpRecords.classes.length > 0)) return;
    Promise.all([
      fetch("/api/v1/students", { cache: "no-store" }).then((res) => res.ok ? res.json() : { data: [] }),
      fetch("/api/v1/classes", { cache: "no-store" }).then((res) => res.ok ? res.json() : { data: [] }),
    ]).then(([studentsRes, classesRes]) => {
      setJumpRecords({
        students: (studentsRes.data ?? []).map((item: { id: string; name: string }) => ({ id: item.id, name: item.name })),
        classes: (classesRes.data ?? []).map((item: { id: string; name: string }) => ({ id: item.id, name: item.name })),
      });
    }).catch(() => undefined);
  }, [jumpOpen, jumpRecords.students.length, jumpRecords.classes.length]);

  const navGroups = [
    { title: "Teaching", paths: ["/dashboard", "/timetable", "/students", "/classes", "/homework"] },
    { title: "Records & updates", paths: ["/notes", "/progress", "/messages", "/fees", "/transfers"] },
    { title: "Resources", paths: ["/lessons", "/library", "/grades"] },
    { title: "Workspace", paths: isManager ? ["/account", "/team", "/settings"] : ["/account"] },
  ];

  const jumpItems = nav.filter((item) => {
    if (!isManager && (item.href === "/team" || item.href === "/settings")) return false;
    if (!jumpQuery.trim()) return true;
    const q = jumpQuery.toLowerCase();
    return t(item.label).toLowerCase().includes(q) || item.keywords.includes(q) || item.href.includes(q);
  });

  const matchingStudents = jumpQuery.trim()
    ? jumpRecords.students.filter((student) => student.name.toLowerCase().includes(jumpQuery.toLowerCase())).slice(0, 5)
    : [];
  const matchingClasses = jumpQuery.trim()
    ? jumpRecords.classes.filter((cls) => cls.name.toLowerCase().includes(jumpQuery.toLowerCase())).slice(0, 5)
    : [];
  const firstJumpHref = matchingStudents[0]
    ? `/students/${matchingStudents[0].id}`
    : matchingClasses[0]
      ? `/classes/${matchingClasses[0].id}`
      : jumpItems[0]?.href;

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    try {
      localStorage.setItem("teach-portal-theme", next);
    } catch {
      // Storage can be unavailable in private browsing; the toggle still works for this visit.
    }
    document.documentElement.classList.toggle("dark", next === "dark");
    window.dispatchEvent(new Event(THEME_EVENT));
    showToast(next === "dark" ? t("Dark mode on") : t("Light mode on"), "success", 1800);
  }
  async function signOut() {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }
  return <div className="portal-shell"><a className="skip-link" href="#workspace-content">{t("Skip to content")}</a>
    <div className={`mobile-nav-backdrop ${menuOpen ? "open" : ""}`} onClick={() => setMenuOpen(false)} />
    <aside id="workspace-navigation" className={`sidebar ${menuOpen ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark"><BookOpenCheck size={19} /></div><div><div className="brand-name">Classman</div></div><Button variant="ghost" size="sm" className="mobile-menu-close" onClick={() => setMenuOpen(false)} aria-label={t("Close menu")}><X size={17} /></Button></div>
      <div className="center-switcher"><div className="center-avatar">{centerName.slice(0, 1).toUpperCase()}</div><div className="center-info"><div className="center-name">{centerName}</div><div className="center-label">{t(centerMode === "SOLO" ? "Solo workspace" : centerMode === "TEAM" ? "Teaching team" : "Tutoring center")}</div></div></div>
      {navGroups.map((group) => <div key={group.title} className="nav-group"><div className="nav-label">{t(group.title)}</div><nav className="nav-list" aria-label={t(group.title)}>{group.paths.map((path) => { const { href, label, icon: Icon } = nav.find((item) => item.href === path)!; const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`)) || (href === "/timetable" && pathname.startsWith("/sessions/")); return <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={`nav-link ${active ? "active" : ""}`} onClick={() => setMenuOpen(false)}><Icon className="nav-icon" strokeWidth={1.8} />{t(label)}</Link>; })}</nav></div>)}
      <div className="sidebar-bottom"><div className="profile-row"><Link href="/account" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-0.5 hover:opacity-85" onClick={() => setMenuOpen(false)}><div className="profile-avatar">{userName.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</div><div className="profile-meta"><div className="profile-name">{userName}</div><div className="profile-role">{t(role.toLowerCase())}</div></div></Link><Button variant="ghost" size="sm" className="signout" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={15} /></Button></div></div>
    </aside>
    <div className="main-area" id="workspace-content" tabIndex={-1}>
      <header className="topbar"><div style={{ display: "flex", alignItems: "center", gap: 12 }}><Button variant="ghost" size="icon" className="mobile-menu-button" onClick={() => setMenuOpen(true)} aria-label={t("Open menu")} aria-expanded={menuOpen} aria-controls="workspace-navigation"><Menu size={16} /></Button><nav className="crumb" aria-label={t("Breadcrumb")}><Link href="/dashboard" className="hover:underline">Classman</Link><span>/</span>{isDetailRoute && matchedNav ? <><strong><Link href={matchedNav.href} className="hover:underline">{page}</Link></strong></> : <strong>{page}</strong>}</nav></div><div className="topbar-right"><Button type="button" variant="outline" size="sm" className="h-9 gap-2 px-3 text-xs text-muted-foreground" onClick={() => { setJumpQuery(""); setJumpOpen(true); }} aria-label={t("Quick jump")} aria-keyshortcuts="Control+K Meta+K"><Search size={13} /><span className="hidden sm:inline">{t("Jump to…")}</span><kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium md:inline">⌘K</kbd></Button><span className="today-label">{formatShortDate(new Date(), language, timezone)}</span><LanguageSelect /><Button variant="ghost" size="sm" className="min-h-9 min-w-9" onClick={toggleTheme} aria-label={theme === "light" ? t("Switch to dark mode") : t("Switch to light mode")}>{theme === "light" ? <Moon size={15} /> : <Sun size={15} />}</Button></div></header>
      {children}
      {jumpOpen && <DialogShell labelledBy="quick-jump-heading" description={t("Search pages, students and classes.")} onClose={() => setJumpOpen(false)}>
        <header className="modal-head"><div><h2 id="quick-jump-heading">{t("Quick jump")}</h2></div><Button variant="ghost" size="sm" onClick={() => setJumpOpen(false)} aria-label={t("Close")}><X size={17} /></Button></header>
        <div className="modal-body">
          <label className="search-field mb-3"><Search size={14} /><Input autoFocus aria-label={t("Jump to…")} placeholder={t("Search pages, students, or classes…")} value={jumpQuery} onChange={(event) => setJumpQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && firstJumpHref) { event.preventDefault(); setJumpOpen(false); router.push(firstJumpHref); } }} /></label>
          <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {matchingStudents.map((student) => (
              <Link key={student.id} href={`/students/${student.id}`} onClick={() => setJumpOpen(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-accent">
                <GraduationCap size={15} className="text-muted-foreground" />
                <span className="font-medium">{student.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{t("Student")}</span>
              </Link>
            ))}
            {matchingClasses.map((cls) => (
              <Link key={cls.id} href={`/classes/${cls.id}`} onClick={() => setJumpOpen(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-accent">
                <UsersRound size={15} className="text-muted-foreground" />
                <span className="font-medium">{cls.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{t("Class")}</span>
              </Link>
            ))}
            {jumpItems.map((item) => {
              const Icon = item.icon;
              return <Link key={item.href} href={item.href} onClick={() => setJumpOpen(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-accent">
                <Icon size={15} className="text-muted-foreground" />
                <span className="font-medium">{t(item.label)}</span>
                <span className="ml-auto text-xs text-muted-foreground">{item.href}</span>
              </Link>;
            })}
            {jumpItems.length === 0 && matchingStudents.length === 0 && matchingClasses.length === 0 && <p className="empty-copy py-6 text-center">{t("No matching pages or records.")}</p>}
          </div>
        </div>
      </DialogShell>}
    </div>
  </div>;
}
