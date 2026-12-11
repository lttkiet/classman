import { redirect } from "next/navigation";
import { PortalShell } from "@/components/PortalShell";
import { WorkspaceFormatProvider } from "@/components/WorkspaceFormatProvider";
import { getWorkspace } from "@/lib/workspace";

export default async function PortalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const workspace = await getWorkspace();
  if (!workspace) redirect("/login");
  if (!workspace.center || !workspace.membership) redirect("/setup");
  return (
    <WorkspaceFormatProvider timezone={workspace.center.timezone} currency={workspace.center.currency}>
      <PortalShell
        userName={workspace.user.name}
        centerName={workspace.center.name}
        centerMode={workspace.center.mode}
        role={workspace.membership.role}
        timezone={workspace.center.timezone}
      >
        {children}
      </PortalShell>
    </WorkspaceFormatProvider>
  );
}
