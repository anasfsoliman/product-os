import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
  agentRules: false,
  distDir: process.env.PRODUCT_OS_BUILD_DIR || ".next",
  // Temporary: lets the one-off /api/admin/migrate bootstrap route read the
  // migration SQL files at runtime — they're never imported, so Next's file
  // tracing wouldn't otherwise bundle them into that route's function.
  // Remove alongside app/api/admin/migrate/route.ts once migrations have
  // been applied to the real deployment.
  outputFileTracingIncludes: {
    "/api/admin/migrate": ["./db/migrations/**"],
  },
};
export default config;
