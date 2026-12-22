import type { Metadata } from "next";
import { publicAlignments } from "@/server/public-api";
export const metadata: Metadata = {
  title: "Alignments · Product OS",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function PublicAlignmentsPage() {
  let data: Awaited<ReturnType<typeof publicAlignments>> | null = null;
  try {
    data = await publicAlignments({});
  } catch (e) {
    if (!(e instanceof Error && e.message === "configuration_missing")) throw e;
  }
  if (!data)
    return (
      <main className="panel">
        <h1>Alignments</h1>
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );
  return (
    <main className="panel">
      <h1>Alignments</h1>
      <table className="portfolio-table">
        <thead>
          <tr>
            <th>Meeting</th>
            <th>Type</th>
            <th>Presented</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => (
            <tr key={item.meetingId}>
              <td>
                <a href={`/alignments-public/${item.meetingId}`}>{item.title}</a>
              </td>
              <td>{item.meetingTypeName}</td>
              <td>{item.presentedAt ? new Date(item.presentedAt).toLocaleDateString() : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data.items.length && <p>No published alignments yet.</p>}
    </main>
  );
}
