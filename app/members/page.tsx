import { redirect } from "next/navigation";
import { privateMode } from "@/server/config";
import { session } from "@/server/auth";
import { ownWorkspaceId } from "@/server/workspace-auth";
import WorkspaceMembers from "@/components/workspace-members";
export const dynamic = "force-dynamic";

export default async function MembersPage() {
  if (!privateMode())
    return (
      <main className="panel">
        <h1>Members</h1>
        <p>Configure the database and authentication before opening this deployment.</p>
      </main>
    );
  const user = await session();
  if (!user) redirect("/sign-in");
  const workspaceId = await ownWorkspaceId(user.id).catch(() => null);
  if (!workspaceId)
    return (
      <main className="panel">
        <h1>Members</h1>
        <p>No workspace membership found for your account.</p>
      </main>
    );
  return <WorkspaceMembers workspaceId={workspaceId} />;
}
