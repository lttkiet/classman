import { SettingsPage } from "@/components/SettingsPage";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page() {
  const ctx = await requireWorkspace();
  return <SettingsPage role={ctx.membership.role} />;
}
