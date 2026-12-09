import { TimetablePage } from "@/components/TimetablePage";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page() {
  const ctx = await requireWorkspace();
  return <TimetablePage role={ctx.membership.role} userId={ctx.user.id} />;
}
