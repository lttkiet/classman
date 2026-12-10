"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import {
  ArrowRightLeft,
  BookOpenCheck,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  Files,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  NotebookPen,
  ReceiptText,
  Settings2,
  Sun,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { LanguageSelect, useLanguage } from "@/components/LanguageProvider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";

const nav = [
  { href: "/dashboard", label: "Today", icon: LayoutDashboard },
  { href: "/timetable", label: "Timetable", icon: CalendarDays },
  { href: "/groups", label: "Classes", icon: UsersRound },
  { href: "/learners", label: "Students", icon: GraduationCap },
  { href: "/fees", label: "Fees", icon: ReceiptText },
  { href: "/messages", label: "Messages", icon: MessageSquare },
  { href: "/settings", label: "Settings", icon: Settings2 },
  { href: "/grades", label: "Grade labels", icon: GraduationCap },
  { href: "/lessons", label: "Lesson library", icon: NotebookPen },
  { href: "/library", label: "Materials library", icon: Files },
  { href: "/notes", label: "Session notes", icon: NotebookPen },
  { href: "/assignments", label: "Homework", icon: ClipboardList },
  { href: "/progress", label: "Progress", icon: ChartNoAxesColumnIncreasing },
  { href: "/transfers", label: "Transfers", icon: ArrowRightLeft },
];

type Props = { children: React.ReactNode; userName: string; centerName: string; role: string };

const THEME_EVENT = "classman-theme-change";
const subscribeToTheme = (callback: () => void) => {
  window.addEventListener(THEME_EVENT, callback);
  return () => window.removeEventListener(THEME_EVENT, callback);
};
const getThemeSnapshot = (): "light" | "dark" =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export function PortalShell({ children, userName, centerName, role }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, () => "light");
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const page = t(nav.find((item) => item.href === pathname)?.label ?? (pathname === "/team" ? "Team" : pathname === "/settings" ? "Settings" : "Workspace"));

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
      <div className="brand"><div className="brand-mark"><BookOpenCheck size={19} /></div><div><div className="brand-name">Classman</div><div className="brand-caption">{t("A calmer way to teach")}</div></div><Button variant="ghost" size="sm" className="mobile-menu-close" onClick={() => setMenuOpen(false)} aria-label={t("Close menu")}><X size={17} /></Button></div>
      <div className="center-switcher"><div className="center-avatar">{centerName.slice(0, 1).toUpperCase()}</div><div className="center-info"><div className="center-name">{centerName}</div><div className="center-label">{t("Tutoring center")}</div></div></div>
      {[{ title: "Daily work", paths: ["/dashboard", "/timetable", "/notes", "/assignments", "/progress"] }, { title: "Students and classes", paths: ["/learners", "/groups", "/fees", "/transfers"] }, { title: "Communication", paths: ["/messages", "/settings"] }, { title: "Teaching resources", paths: ["/grades", "/lessons", "/library"] }].map((group) => <div key={group.title} className="nav-group"><div className="nav-label">{t(group.title)}</div><nav className="nav-list" aria-label={t(group.title)}>{group.paths.map((path) => { const { href, label, icon: Icon } = nav.find((item) => item.href === path)!; return <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={`nav-link ${pathname === href ? "active" : ""}`} onClick={() => setMenuOpen(false)}><Icon className="nav-icon" strokeWidth={1.8} />{t(label)}</Link>; })}</nav></div>)}
      {(role === "OWNER" || role === "MANAGER") && <><div className="nav-label" style={{ marginTop: 24 }}>{t("Center")}</div><nav className="nav-list"><Link href="/team" className={`nav-link ${pathname === "/team" ? "active" : ""}`} onClick={() => setMenuOpen(false)}><Users className="nav-icon" strokeWidth={1.8} />{t("Team and invitations")}</Link></nav></>}
      <div className="sidebar-bottom"><div className="help-card"><div className="help-title">{t("A little help goes a long way")}</div><div className="help-copy">{t("Keep your teaching week thoughtful and your admin light.")}</div><Link href="/lessons" className="help-link">{t("Explore lesson library →")}</Link></div><div className="profile-row"><div className="profile-avatar">{userName.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</div><div className="profile-meta"><div className="profile-name">{userName}</div><div className="profile-role">{t(role.toLowerCase())}</div></div><Button variant="ghost" size="sm" className="signout" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={15} /></Button></div></div>
    </aside>
    <div className="main-area" id="workspace-content" tabIndex={-1}>
      <header className="topbar"><div style={{ display: "flex", alignItems: "center", gap: 12 }}><Button variant="ghost" size="icon" className="mobile-menu-button" onClick={() => setMenuOpen(true)} aria-label={t("Open menu")} aria-expanded={menuOpen} aria-controls="workspace-navigation"><Menu size={16} /></Button><div className="crumb"><span>Classman</span><span>/</span><strong>{page}</strong></div></div><div className="topbar-right"><span className="today-label">{new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en", { weekday: "short", month: "short", day: "numeric", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date())}</span><LanguageSelect /><Button variant="ghost" size="sm" onClick={toggleTheme} aria-label={theme === "light" ? t("Switch to dark mode") : t("Switch to light mode")}>{theme === "light" ? <Moon size={15} /> : <Sun size={15} />}</Button><div className="icon-button" aria-label={t("Teaching workspace")}><BookOpenCheck size={15} /></div></div></header>
      {children}
    </div>
  </div>;
}
