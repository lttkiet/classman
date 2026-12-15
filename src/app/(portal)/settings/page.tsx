import { notFound } from "next/navigation";
import { SettingsPage } from "@/components/SettingsPage";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page() {
  const ctx = await requireWorkspace();
  if (ctx.membership.role === "TEACHER") notFound();
  return <SettingsPage role={ctx.membership.role} />;
}
