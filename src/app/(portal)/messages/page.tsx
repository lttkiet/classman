import { MessagesPage } from "@/components/MessagesPage";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page({ searchParams }: { searchParams: Promise<{ learner?: string; learners?: string; session?: string; type?: string }> }) {
  await requireWorkspace();
  const params = await searchParams;
  const initialLearners = params.learners ? params.learners.split(",").map((id) => id.trim()).filter(Boolean) : undefined;
  return <MessagesPage initialLearner={params.learner} initialLearners={initialLearners} sessionId={params.session} initialType={params.type} />;
}
