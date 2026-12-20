import "server-only";
import { consumeFlow } from "./persistence.ts";
import { ensureOwnWorkspace, consumePendingInvites } from "./workspace-auth.ts";
import { cookies } from "next/headers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { db } from "./db.ts";
import { allowedEmail, env, origin, privateMode } from "./config.ts";
import { digest, secret, seal, unseal } from "./crypto.ts";
import { jsonFetch } from "./http.ts";
export const cookieName = "product-os-session";
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};
const jwks = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
export async function session() {
  if (!privateMode()) return null;
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const { rows } = await db().query(
    "SELECT u.id,u.email FROM sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()",
    [digest(token)],
  );
  return rows[0] && allowedEmail(rows[0].email)
    ? (rows[0] as { id: string; email: string })
    : null;
}
export async function requireUser() {
  const user = await session();
  if (!user) throw Error("unauthorized");
  return user;
}
export function sameOrigin(request: Request) {
  if (request.headers.get("origin") !== origin()) throw Error("forbidden");
}
export async function loginStart() {
  if (process.env.AUTH_APPROVED !== "true")
    throw Error("connection_approval_required");
  const state = secret(),
    browser = secret(),
    verifier = secret(),
    nonce = secret();
  const payload = { verifier, nonce };
  await db().query(
    "INSERT INTO oauth_flows(state_hash,browser_hash,provider,encrypted_payload,expires_at) VALUES($1,$2,'login',$3,now()+interval '10 minutes')",
    [digest(state), digest(browser), seal(payload, "login")],
  );
  (await cookies()).set("product-os-oauth", browser, {
    ...cookieOptions,
    maxAge: 600,
  });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env("GOOGLE_AUTH_CLIENT_ID"),
    redirect_uri: origin() + "/api/auth/callback",
    response_type: "code",
    scope: "openid email",
    state,
    nonce,
    code_challenge: Buffer.from(digest(verifier), "hex").toString("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}
export async function loginFinish(url: URL) {
  if (process.env.AUTH_APPROVED !== "true")
    throw Error("connection_approval_required");
  const state = url.searchParams.get("state"),
    code = url.searchParams.get("code"),
    browser = (await cookies()).get("product-os-oauth")?.value;
  if (!state || !code || !browser) throw Error("login_session_missing");
  const encrypted = await consumeFlow(
    (sql, values) => db().query(sql, values),
    digest(state),
    digest(browser),
    "login",
    null,
  ).catch((error) => { if (error instanceof Error && error.message === "forbidden") throw Error("login_session_expired"); throw error; });
  const { verifier, nonce } = unseal<{ verifier: string; nonce: string }>(
    encrypted,
    "login",
  );
  const token = await jsonFetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        code_verifier: verifier,
        client_id: env("GOOGLE_AUTH_CLIENT_ID"),
        client_secret: env("GOOGLE_AUTH_CLIENT_SECRET"),
        redirect_uri: origin() + "/api/auth/callback",
        grant_type: "authorization_code",
      }),
    },
    "google",
  );
  const { payload } = await jwtVerify(token.id_token, jwks, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: env("GOOGLE_AUTH_CLIENT_ID"),
    algorithms: ["RS256"],
  });
  if (
    payload.nonce !== nonce ||
    payload.email_verified !== true ||
    typeof payload.email !== "string" ||
    !payload.sub
  )
    throw Error("login_identity_invalid");
  if (!allowedEmail(payload.email)) throw Error("login_account_not_allowed");
  const user = await db().query(
    "INSERT INTO app_users(subject,email) VALUES($1,$2) ON CONFLICT(subject) DO UPDATE SET email=EXCLUDED.email RETURNING id",
    [payload.sub, payload.email.toLowerCase()],
  );
  // Join a workspace someone invited this email into (if any) BEFORE falling
  // back to creating a brand-new one of their own — order matters, since
  // ensureOwnWorkspace only creates a workspace when no membership exists yet.
  // Migration 002 only backfills workspaces for users that existed at
  // migration time; every login re-applies both of these, a no-op after the
  // first time for a given user.
  await consumePendingInvites(user.rows[0].id, payload.email.toLowerCase());
  await ensureOwnWorkspace(user.rows[0].id, payload.email.toLowerCase());
  const sid = secret();
  await db().query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",
    [digest(sid), user.rows[0].id],
  );
  (await cookies()).set(cookieName, sid, { ...cookieOptions, maxAge: 28800 });
  (await cookies()).delete("product-os-oauth");
}
