import { redirect } from "next/navigation";
import { privateMode } from "@/server/config";
import { session } from "@/server/auth";
import { ownWorkspaceId } from "@/server/workspace-auth";
import ApprovalInbox from "@/components/approval-inbox";
export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  if (!privateMode())
    return (
      <main className="panel">
        <h1>Approvals</h1>
        <p>Configure the database and authentication before opening this deployment.</p>
      </main>
    );
  const user = await session();
  if (!user) redirect("/sign-in");
  const workspaceId = await ownWorkspaceId(user.id).catch(() => null);
  if (!workspaceId)
    return (
      <main className="panel">
        <h1>Approvals</h1>
        <p>No workspace membership found for your account.</p>
      </main>
    );
  return <ApprovalInbox workspaceId={workspaceId} />;
}
