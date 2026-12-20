import type { Metadata } from "next";
import { publicRoadmap } from "@/server/public-api";
import { flattenSearchParams } from "@/lib/public-views";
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
  if (!data)
    return (
      <main className="panel">
        <h1>Roadmap</h1>
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );

  return (
    <main className="panel">
      <h1>Roadmap</h1>
      <form>
        <input type="search" name="q" defaultValue={sp.q} placeholder="Search features" />
        <button type="submit">Search</button>
      </form>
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
      {!data.items.length && <p>No published roadmap features match these filters.</p>}
      <p>
        {data.total} total feature{data.total === 1 ? "" : "s"}
      </p>
    </main>
  );
}
