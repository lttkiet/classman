import { MessagesPage } from "@/components/MessagesPage";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page({ searchParams }: { searchParams: Promise<{ learner?: string; session?: string; type?: string }> }) {
  await requireWorkspace();
  const params = await searchParams;
  return <MessagesPage initialLearner={params.learner} sessionId={params.session} initialType={params.type} />;
}
