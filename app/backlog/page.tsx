import type { Metadata } from "next";
import { publicBacklog } from "@/server/public-api";
import { flattenSearchParams } from "@/lib/public-views";
import { groupByStatusOrdered } from "@/lib/board-view";
import { REQUEST_STATUS } from "@/lib/proposal-types";
import ViewToggle from "@/components/view-toggle";
import SavedViews from "@/components/saved-views";
import WorkspaceNav from "@/components/workspace-nav";
import { PageHeading } from "@/components/shared";
import { resolvePmWorkspaceId } from "@/server/saved-views";
export const metadata: Metadata = {
  title: "Backlog · Product OS",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function BacklogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = flattenSearchParams(await searchParams);
  let data: Awaited<ReturnType<typeof publicBacklog>> | null = null;
  try {
    data = await publicBacklog(sp);
  } catch (e) {
    if (!(e instanceof Error && e.message === "configuration_missing")) throw e;
  }
  const pmWorkspaceId = await resolvePmWorkspaceId();
  if (!data)
    return (
      <main className="panel">
        <WorkspaceNav current="backlog" showPrivate={!!pmWorkspaceId} />
        <PageHeading eyebrow="Team workspace" title="Backlog" />
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );

  return (
    <main className="panel">
      <WorkspaceNav current="backlog" showPrivate={!!pmWorkspaceId} />
      <PageHeading eyebrow="Team workspace" title="Backlog" />
      <form>
        <input type="search" name="q" defaultValue={sp.q} placeholder="Search" />
        <select name="status" defaultValue={sp.status || ""}>
          <option value="">All statuses</option>
          {data.facets.statuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select name="team" defaultValue={sp.team || ""}>
          <option value="">All teams</option>
          {data.facets.teams.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select name="category" defaultValue={sp.category || ""}>
          <option value="">All categories</option>
          {data.facets.categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button type="submit">Filter</button>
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
          page="backlog"
          basePath="/backlog"
          currentQueryString={new URLSearchParams(sp).toString()}
        />
      )}
      {sp.view === "board" ? (
        <div className="board-columns">
          {groupByStatusOrdered(data.items, REQUEST_STATUS.options).map((column) => (
            <div className="board-column" key={column.status}>
              <h3>
                <span>{column.status}</span>
                <span>{column.items.length}</span>
              </h3>
              <div className="board-column-items">
                {column.items.map((item) => (
                  <div className="request-card" key={item.id}>
                    <strong>{item.reference}</strong>
                    <p>{item.title}</p>
                    <small>
                      {item.requestingTeam} · {item.confirmedDeliveryDate || "Not set"}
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
              <th>Reference</th>
              <th>Title</th>
              <th>Requester</th>
              <th>Team</th>
              <th>Status</th>
              <th>Delivery</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.id}>
                <td>{item.reference}</td>
                <td>{item.title}</td>
                <td>{item.requesterName}</td>
                <td>{item.requestingTeam}</td>
                <td>{item.status}</td>
                <td>{item.confirmedDeliveryDate || "Not set"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!data.items.length && <p>No requests match these filters.</p>}
      <p>
        {data.total} total request{data.total === 1 ? "" : "s"}
      </p>
      <a className="btn primary" href="/request">
        Submit a request
      </a>
    </main>
  );
}
