import { WorkspacePage } from "@/components/WorkspacePage";
import { requireWorkspace } from "@/lib/workspace";

export default async function StudentsPage() {
  const ctx = await requireWorkspace();
  return <WorkspacePage section="learners" role={ctx.membership.role} />;
}
