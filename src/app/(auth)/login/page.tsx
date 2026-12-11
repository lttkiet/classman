import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { getSupportContact } from "@/lib/support";
import { getWorkspace } from "@/lib/workspace";

export default async function LoginPage() {
  await headers();
  const workspace = await getWorkspace();
  if (workspace) redirect(workspace.center ? "/dashboard" : "/setup");
  return <Suspense fallback={null}><AuthForm initialMode="login" supportContact={getSupportContact()} /></Suspense>;
}
