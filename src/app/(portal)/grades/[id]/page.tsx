import { GradePage } from "@/components/GradePage";
import { requireWorkspace } from "@/lib/workspace";

export default async function GradeDetailRoute({ params }: { params: Promise<{ id: string }> }) {
  await requireWorkspace();
  const { id } = await params;
  return <GradePage gradeId={id} />;
}
