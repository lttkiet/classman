import { redirect } from "next/navigation";

export default async function LegacyGroupRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/classes/${id}`);
}
