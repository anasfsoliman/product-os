# Product OS

A product-management workspace with a public client-side demo and a separate authenticated production mode.

## Local development
Requires Node.js 22.6+ and pnpm.

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Visit /sign-in and choose Try Demo, or open /demo directly. Demo requires no credentials or database. / uses the existing local prototype unless private mode is configured.

## Demo Mode
/demo is statically rendered and shares UI components with the private workspace. It uses fictional seed data and browser storage under product-os:public-demo:v1. The persistent banner offers Reset Demo, Log In, Sign Up, and Exit Demo. Sign Up currently leads to the existing allowlisted login page; public registration is not enabled.

AI, task generation, and integrations are local simulations. Demo API calls are blocked by the shared data-access guard and CSP connect-src 'none'. Middleware marks demo browsing with an HttpOnly cookie and rejects all /api/* routes before authentication or database work. Opening /sign-in exits demo mode and clears that marker without changing production login credentials. The marker is browser-wide: a private tab in the same browser must exit demo before using APIs. Demo navigation uses local state/hash routes, not API requests. Static HTML, JavaScript and CSS are served normally; zero API requests does not mean zero asset downloads.

## Private production deployment
Keep secrets in the hosting provider's environment settings. Populate placeholders in .env.example only in a private environment. Use a separate database and encryption key per environment. Apply db/migrations with pnpm db:migrate. Configure the existing allowlist and Google OAuth callback /api/auth/callback, then enable AUTH_APPROVED. Vercel forces private mode for the main workspace; /demo remains public and isolated. Connector OAuth and AI processing require their explicit configuration flags. Never commit .env.local or .vercel.

```sh
pnpm test
pnpm typecheck
pnpm build
```

Deploy this Next.js app to a compatible Node hosting service. Configure APP_ORIGIN to its HTTPS origin. Do not remove production session checks to expose the demo.

## Public repository safety
Commit only source, synthetic examples, schema migrations and placeholder configuration.
Keep deployment metadata, credentials, runtime databases, exports and internal reference
documents out of version control. Review publication rights and dependency licenses before
publishing. No license is granted by this repository until its owner chooses one.
