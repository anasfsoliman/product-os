// Backlog/Roadmap/Projects/Approvals/Members each render as a fully
// standalone page (no shared layout — Backlog/Roadmap/Projects are public,
// Approvals/Members are PM-only), so none of them had any way to move
// between the others without typing a URL. This is a plain link bar (no
// client JS) reusing the existing .segmented styling, rendered at the top
// of all five — never itself fetches or gates anything, since that's each
// page's own job; it only decides which links to show.
const PUBLIC_LINKS = [
  { key: "backlog", href: "/backlog", label: "Backlog" },
  { key: "roadmap", href: "/roadmap", label: "Roadmap" },
  { key: "projects", href: "/projects", label: "Projects" },
] as const;
const PRIVATE_LINKS = [
  { key: "approvals", href: "/approvals", label: "Approvals" },
  { key: "members", href: "/members", label: "Members" },
] as const;

export default function WorkspaceNav({
  current,
  showPrivate,
}: {
  current: "backlog" | "roadmap" | "projects" | "approvals" | "members";
  showPrivate: boolean;
}) {
  const links = showPrivate
    ? [...PUBLIC_LINKS, ...PRIVATE_LINKS]
    : PUBLIC_LINKS;
  return (
    <nav className="segmented workspace-nav" aria-label="Workspace navigation">
      {links.map((l) => (
        <a key={l.key} href={l.href} className={l.key === current ? "active" : ""}>
          {l.label}
        </a>
      ))}
    </nav>
  );
}
