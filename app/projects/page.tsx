import type { Metadata } from "next";
import { publicProjects } from "@/server/public-api";
import { flattenSearchParams } from "@/lib/public-views";
export const metadata: Metadata = {
  title: "Projects · Product OS",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = flattenSearchParams(await searchParams);
  let data: Awaited<ReturnType<typeof publicProjects>> | null = null;
  try {
    data = await publicProjects(sp);
  } catch (e) {
    if (!(e instanceof Error && e.message === "configuration_missing")) throw e;
  }
  if (!data)
    return (
      <main className="panel">
        <h1>Projects</h1>
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );

  return (
    <main className="panel">
      <h1>Projects</h1>
      <form>
        <input type="search" name="q" defaultValue={sp.q} placeholder="Search projects" />
        <button type="submit">Search</button>
      </form>
      <table className="portfolio-table">
        <thead>
          <tr>
            <th>Project</th>
            <th>Account/partner</th>
            <th>Status</th>
            <th>Teams</th>
            <th>Owner</th>
            <th>Next actions</th>
            <th>Target dates</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => (
            <tr key={item.id}>
              <td>
                {item.name}
                {item.publicDescription && <p>{item.publicDescription}</p>}
              </td>
              <td>{item.accountOrPartner || "—"}</td>
              <td>{item.status}</td>
              <td>{item.participatingTeams.join(", ") || "—"}</td>
              <td>{item.ownerName || "—"}</td>
              <td>
                {item.publicNextActions.length ? (
                  <ul>
                    {item.publicNextActions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                ) : (
                  "—"
                )}
              </td>
              <td>
                {item.targetDateStart || "?"} – {item.targetDateEnd || "?"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data.items.length && <p>No published projects match these filters.</p>}
      <p>
        {data.total} total project{data.total === 1 ? "" : "s"}
      </p>
    </main>
  );
}
