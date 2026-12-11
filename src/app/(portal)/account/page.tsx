import { AccountPage } from "@/components/AccountPage";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/workspace";

export default async function Page() {
  const ctx = await requireWorkspace();
  const user = await db.user.findUnique({
    where: { id: ctx.user.id },
    select: { id: true, name: true, email: true, emailVerified: true, image: true, twoFactorEnabled: true },
  });
  if (!user) throw new Error("Signed-in user was not found.");
  return <AccountPage user={user} />;
}
