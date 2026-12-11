import { WorkspacePage } from "@/components/WorkspacePage";
import { requireWorkspace } from "@/lib/workspace";

export default async function HomeworkPage() {
  const ctx = await requireWorkspace();
  return <WorkspacePage section="assignments" role={ctx.membership.role} />;
}
