import type { MetadataRoute } from "next";
// Redundant with each public page's own `robots: { index: false }` metadata (the
// load-bearing mechanism, since a disallow here can itself prevent a crawler from
// ever seeing that per-page instruction). Public views stay link-accessible but
// excluded from search-engine indexing, per the PRD's protective default.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: ["/backlog", "/roadmap", "/projects", "/request", "/alignments-public"],
    },
  };
}
