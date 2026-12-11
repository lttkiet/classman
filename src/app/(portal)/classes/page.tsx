import { WorkspacePage } from "@/components/WorkspacePage";
import { requireWorkspace } from "@/lib/workspace";

export default async function ClassesPage() {
  const ctx = await requireWorkspace();
  return <WorkspacePage section="groups" role={ctx.membership.role} />;
}
