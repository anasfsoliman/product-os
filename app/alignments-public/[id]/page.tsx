import type { Metadata } from "next";
import { publicAlignmentDetail } from "@/server/public-api";
export const metadata: Metadata = {
  title: "Alignment · Product OS",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function PublicAlignmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let data: Awaited<ReturnType<typeof publicAlignmentDetail>> | null = null;
  let setupRequired = false;
  try {
    data = await publicAlignmentDetail(id);
  } catch (e) {
    if (e instanceof Error && e.message === "configuration_missing") setupRequired = true;
    else if (!(e instanceof Error && (e.message === "not_found" || e.message === "invalid_request")))
      throw e;
  }
  if (setupRequired)
    return (
      <main className="panel">
        <h1>Alignments</h1>
        <p>
          This workspace has not been configured for public viewing yet. An
          admin needs to set PUBLIC_WORKSPACE_ID.
        </p>
      </main>
    );
  if (!data)
    return (
      <main className="panel">
        <h1>Alignment not found</h1>
        <p>This alignment is not published, or the link is incorrect.</p>
      </main>
    );
  return (
    <main className="panel">
      <h1>{data.title}</h1>
      <p>
        {data.meetingTypeName} — presented{" "}
        {data.presentedAt ? new Date(data.presentedAt).toLocaleDateString() : "—"}
      </p>
      {(data.teams as { id: string; name: string }[]).map((team) => (
        <section key={team.id}>
          <h2>{team.name}</h2>
          {(data.items as any[])
            .filter((i) => i.teamId === team.id)
            .map((item, i) => (
              <div key={i} className="request-card">
                <strong>{item.title}</strong>
                <span className="segmented">{item.statusLabel}</span>
                {item.confirmedDate && <p>Target: {item.confirmedDate}</p>}
              </div>
            ))}
        </section>
      ))}
    </main>
  );
}
