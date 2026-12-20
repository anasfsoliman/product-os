import { redirect } from "next/navigation";
import { privateMode } from "@/server/config";
import { session } from "@/server/auth";
import { ownWorkspaceId } from "@/server/workspace-auth";
import AlignmentWorkspace from "@/components/alignment-workspace";
export const dynamic = "force-dynamic";

export default async function AlignmentsPage() {
  if (!privateMode())
    return (
      <main className="panel">
        <h1>Alignments</h1>
        <p>Configure the database and authentication before opening this deployment.</p>
      </main>
    );
  const user = await session();
  if (!user) redirect("/sign-in");
  const workspaceId = await ownWorkspaceId(user.id).catch(() => null);
  if (!workspaceId)
    return (
      <main className="panel">
        <h1>Alignments</h1>
        <p>No workspace membership found for your account.</p>
      </main>
    );
  return <AlignmentWorkspace workspaceId={workspaceId} />;
}
