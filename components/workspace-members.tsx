"use client";
import { useEffect, useState } from "react";
import { PageHeading, Field, Badge } from "./shared";
import WorkspaceNav from "./workspace-nav";

type Member = { user_id: string; role: string; email: string; display_name: string | null };
type Invite = { id: string; email: string; role: string; created_at: string };

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

export default function WorkspaceMembers({ workspaceId }: { workspaceId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [error, setError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  async function load() {
    setMembers(await api<Member[]>(`workspace/members?workspaceId=${workspaceId}`));
    try {
      setInvites(await api<Invite[]>(`workspace/invites?workspaceId=${workspaceId}`));
      setIsAdmin(true);
    } catch {
      setIsAdmin(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function invite(form: FormData) {
    setError("");
    try {
      await api("workspace/invites", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          email: String(form.get("email") || ""),
          role: String(form.get("role") || "contributor"),
        }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  async function revoke(inviteId: string) {
    setError("");
    try {
      await api("workspace/invites/revoke", {
        method: "POST",
        body: JSON.stringify({ workspaceId, inviteId }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  async function changeRole(memberUserId: string, role: string) {
    setError("");
    try {
      await api("workspace/members/role", {
        method: "POST",
        body: JSON.stringify({ workspaceId, memberUserId, role }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  async function remove(memberUserId: string) {
    setError("");
    try {
      await api("workspace/members/remove", {
        method: "POST",
        body: JSON.stringify({ workspaceId, memberUserId }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  return (
    <main className="panel">
      <WorkspaceNav current="members" showPrivate />
      <PageHeading eyebrow="Workspace" title="Members" />
      {error && <div role="alert">{error}</div>}

      <h2>Members</h2>
      <table className="portfolio-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            {isAdmin && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.user_id}>
              <td>{m.display_name || "—"}</td>
              <td>{m.email}</td>
              <td>
                {isAdmin ? (
                  <select value={m.role} onChange={(e) => changeRole(m.user_id, e.target.value)}>
                    <option value="admin">admin</option>
                    <option value="pm">pm</option>
                    <option value="contributor">contributor</option>
                  </select>
                ) : (
                  <Badge>{m.role}</Badge>
                )}
              </td>
              {isAdmin && (
                <td>
                  <button className="btn" onClick={() => remove(m.user_id)}>
                    Remove
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {isAdmin && (
        <>
          <h2>Pending invites</h2>
          {!invites.length && <p>No pending invites.</p>}
          <ul>
            {invites.map((inv) => (
              <li key={inv.id}>
                {inv.email} ({inv.role}){" "}
                <button className="btn" onClick={() => revoke(inv.id)}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>

          <h2>Invite someone</h2>
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              invite(new FormData(e.currentTarget));
              e.currentTarget.reset();
            }}
          >
            <Field label="Email">
              <input type="email" name="email" required />
            </Field>
            <Field label="Role">
              <select name="role" defaultValue="contributor">
                <option value="admin">admin</option>
                <option value="pm">pm</option>
                <option value="contributor">contributor</option>
              </select>
            </Field>
            <button className="btn primary" type="submit">
              Send invite
            </button>
          </form>
          <p>
            The invite is consumed automatically the next time that email signs
            in — the person must already be on your Google allowlist
            (<code>ALLOWED_EMAILS</code>) to sign in at all.
          </p>
        </>
      )}
    </main>
  );
}
