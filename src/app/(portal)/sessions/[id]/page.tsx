import { LessonWorkspace } from "@/components/LessonWorkspace";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireWorkspace();
  const { id } = await params;
  return <LessonWorkspace sessionId={id} />;
}
