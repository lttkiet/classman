import { FeesPage } from "@/components/FeesPage";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page({ searchParams }: { searchParams: Promise<{ student?: string }> }) {
  await requireWorkspace();
  const { student } = await searchParams;
  return <FeesPage initialStudent={student} />;
}
