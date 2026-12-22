import type { Metadata } from "next";
import { publicProjects } from "@/server/public-api";
import { flattenSearchParams } from "@/lib/public-views";
import { groupByStatusOrdered } from "@/lib/board-view";
import { PROJECT_STATUS } from "@/lib/proposal-types";
import ViewToggle from "@/components/view-toggle";
import SavedViews from "@/components/saved-views";
import WorkspaceNav from "@/components/workspace-nav";
import { PageHeading } from "@/components/shared";
import { resolvePmWorkspaceId } from "@/server/saved-views";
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
  const pmWorkspaceId = await resolvePmWorkspaceId();
  if (!data)
    return (
      <main className="panel">
        <WorkspaceNav current="projects" showPrivate={!!pmWorkspaceId} />
        <PageHeading eyebrow="Team workspace" title="Projects" />
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );

  return (
    <main className="panel">
      <WorkspaceNav current="projects" showPrivate={!!pmWorkspaceId} />
      <PageHeading eyebrow="Team workspace" title="Projects" />
      <form>
        <input type="search" name="q" defaultValue={sp.q} placeholder="Search projects" />
        <button type="submit">Search</button>
      </form>
      <ViewToggle
        current={sp.view === "board" ? "board" : "table"}
        options={[
          { value: "table", label: "Table" },
          { value: "board", label: "Board" },
        ]}
        searchParams={sp}
      />
      {pmWorkspaceId && (
        <SavedViews
          workspaceId={pmWorkspaceId}
          page="projects"
          basePath="/projects"
          currentQueryString={new URLSearchParams(sp).toString()}
        />
      )}
      {sp.view === "board" ? (
        <div className="board-columns">
          {groupByStatusOrdered(data.items, PROJECT_STATUS.options).map((column) => (
            <div className="board-column" key={column.status}>
              <h3>
                <span>{column.status}</span>
                <span>{column.items.length}</span>
              </h3>
              <div className="board-column-items">
                {column.items.map((item) => (
                  <div className="request-card" key={item.id}>
                    <strong>{item.name}</strong>
                    {item.publicDescription && <p>{item.publicDescription}</p>}
                    <small>
                      {item.accountOrPartner || "—"} ·{" "}
                      {item.ownerName || "Unowned"}
                    </small>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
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
      )}
      {!data.items.length && <p>No published projects match these filters.</p>}
      <p>
        {data.total} total project{data.total === 1 ? "" : "s"}
      </p>
    </main>
  );
}
