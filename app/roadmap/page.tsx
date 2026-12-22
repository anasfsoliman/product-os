import type { Metadata } from "next";
import { publicRoadmap } from "@/server/public-api";
import { flattenSearchParams } from "@/lib/public-views";
import { computeTimelinePositions } from "@/lib/roadmap-timeline";
import ViewToggle from "@/components/view-toggle";
import SavedViews from "@/components/saved-views";
import WorkspaceNav from "@/components/workspace-nav";
import { PageHeading } from "@/components/shared";
import { resolvePmWorkspaceId } from "@/server/saved-views";
export const metadata: Metadata = {
  title: "Roadmap · Product OS",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function RoadmapPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = flattenSearchParams(await searchParams);
  let data: Awaited<ReturnType<typeof publicRoadmap>> | null = null;
  try {
    data = await publicRoadmap(sp);
  } catch (e) {
    if (!(e instanceof Error && e.message === "configuration_missing")) throw e;
  }
  const pmWorkspaceId = await resolvePmWorkspaceId();
  if (!data)
    return (
      <main className="panel">
        <WorkspaceNav current="roadmap" showPrivate={!!pmWorkspaceId} />
        <PageHeading eyebrow="Team workspace" title="Roadmap" />
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );

  return (
    <main className="panel">
      <WorkspaceNav current="roadmap" showPrivate={!!pmWorkspaceId} />
      <PageHeading eyebrow="Team workspace" title="Roadmap" />
      <form>
        <input type="search" name="q" defaultValue={sp.q} placeholder="Search features" />
        <button type="submit">Search</button>
      </form>
      <ViewToggle
        current={sp.view === "timeline" ? "timeline" : "table"}
        options={[
          { value: "table", label: "Table" },
          { value: "timeline", label: "Timeline" },
        ]}
        searchParams={sp}
      />
      {pmWorkspaceId && (
        <SavedViews
          workspaceId={pmWorkspaceId}
          page="roadmap"
          basePath="/roadmap"
          currentQueryString={new URLSearchParams(sp).toString()}
        />
      )}
      {sp.view === "timeline" ? (
        (() => {
          const { scheduled, unscheduled, rangeStart, rangeEnd } =
            computeTimelinePositions(data.items);
          return (
            <>
              <div className="timeline">
                <div className="timeline-head">
                  <span>Feature</span>
                  <div>
                    <span>{rangeStart || "—"}</span>
                    <span>{rangeEnd || "—"}</span>
                  </div>
                </div>
                {scheduled.map(({ item, positionPercent }) => (
                  <div className="timeline-row" key={item.id}>
                    <button type="button">
                      <strong>{item.name}</strong>
                      <small>{item.status}</small>
                    </button>
                    <div className="timeline-track">
                      <div className="timeline-grid" />
                      <div className="timeline-marker" style={{ left: `${positionPercent}%` }}>
                        <i />
                        <span>{item.confirmedTargetDate}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {!scheduled.length && <p>No features have a confirmed target date yet.</p>}
              {unscheduled.length > 0 && (
                <p>
                  {unscheduled.length} feature{unscheduled.length === 1 ? "" : "s"} with no
                  confirmed date — not shown on the timeline.
                </p>
              )}
            </>
          );
        })()
      ) : (
        <table className="portfolio-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Status</th>
              <th>Confirmed timeline</th>
              <th>Summary</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>{item.status}</td>
                <td>{item.confirmedTargetDate || "Not set"}</td>
                <td>{item.publishedSummary || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!data.items.length && <p>No published roadmap features match these filters.</p>}
      <p>
        {data.total} total feature{data.total === 1 ? "" : "s"}
      </p>
    </main>
  );
}
