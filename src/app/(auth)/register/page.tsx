import { Suspense } from "react";
import { headers } from "next/headers";
import { AuthForm } from "@/components/AuthForm";
import { getSupportContact } from "@/lib/support";

export default async function RegisterPage() {
  await headers();
  return <Suspense fallback={null}><AuthForm initialMode="register" supportContact={getSupportContact()} /></Suspense>;
}
