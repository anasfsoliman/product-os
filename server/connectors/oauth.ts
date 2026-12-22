import "server-only";
import { consumeFlow } from "../persistence.ts";
import { cookies } from "next/headers";
import { Provider } from "../../lib/integration-types.ts";
import { db, tx, audit } from "../db.ts";
import { env, origin, providerApproved } from "../config.ts";
import { secret, digest, seal, unseal } from "../crypto.ts";
import { jsonFetch } from "../http.ts";
import { cookieOptions } from "../auth.ts";
type Tokens = {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
  scope?: string;
};
export const permissions = {
  notion:
    "Read selected pages; insert/update tasks only after approval. No schema changes.",
  clickup:
    "Read-only adapter. ClickUp OAuth does not provide a read-only scope; restrict authorized workspaces.",
  readai:
    "meeting:read; short-lived OAuth with refresh rotation. No meeting modifications.",
  gmail: "gmail.readonly (restricted). No mail mutation scopes.",
  github:
    "Read-only Projects + Issues/labels via a GitHub App (user-to-server OAuth). Board status, content and links are never written back — only label creation/application, and only after an approved proposal.",
};
function credentials(p: Provider) {
  const prefix = p === "readai" ? "READAI" : p.toUpperCase();
  return {
    client_id: env(prefix + "_CLIENT_ID"),
    client_secret: env(prefix + "_CLIENT_SECRET"),
  };
}
function gate(p: Provider) {
  if (!providerApproved(p)) throw Error("connection_approval_required");
  if (p === "gmail" && process.env.GMAIL_COMPLIANCE_APPROVED !== "true")
    throw Error("gmail_compliance_required");
}
const tokenUrls = {
  notion: "https://api.notion.com/v1/oauth/token",
  clickup: "https://api.clickup.com/api/v2/oauth/token",
  gmail: "https://oauth2.googleapis.com/token",
  readai: "https://authn.read.ai/oauth2/token",
  github: "https://github.com/login/oauth/access_token",
};
async function exchange(p: Provider, fields: Record<string, string>) {
  const creds = credentials(p);
  const basic = p === "notion" || p === "readai";
  const headers: Record<string, string> = {
    "Content-Type":
      p === "notion" || p === "clickup"
        ? "application/json"
        : "application/x-www-form-urlencoded",
    // GitHub's token endpoint replies form-urlencoded unless explicitly asked for JSON.
    ...(p === "github" ? { Accept: "application/json" } : {}),
  };
  if (basic)
    headers.Authorization =
      "Basic " +
      Buffer.from(creds.client_id + ":" + creds.client_secret).toString(
        "base64",
      );
  const payload = basic ? fields : { ...fields, ...creds };
  return jsonFetch(
    tokenUrls[p],
    {
      method: "POST",
      headers,
      body:
        p === "notion" || p === "clickup"
          ? JSON.stringify(payload)
          : new URLSearchParams(payload),
    },
    p,
  );
}
export async function startOAuth(user: string, p: Provider) {
  gate(p);
  const creds = credentials(p);
  const state = secret(),
    browser = secret(),
    verifier = secret();
  const auths = {
    notion: "https://api.notion.com/v1/oauth/authorize",
    clickup: "https://app.clickup.com/api",
    gmail: "https://accounts.google.com/o/oauth2/v2/auth",
    readai: process.env.READAI_AUTHORIZATION_URL || "",
    github: "https://github.com/login/oauth/authorize",
  };
  if (p === "readai" && !auths.readai)
    throw Error("readai_registration_required");
  const url = new URL(auths[p]);
  if (
    p === "readai" &&
    (url.protocol !== "https:" || url.hostname !== "authn.read.ai")
  )
    throw Error("readai_registration_required");
  await db().query(
    "INSERT INTO oauth_flows(state_hash,browser_hash,user_id,provider,encrypted_payload,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes')",
    [
      digest(state),
      digest(browser),
      user,
      p,
      seal({ verifier }, user + ":" + p),
    ],
  );
  (await cookies()).set("product-os-connect", browser, {
    ...cookieOptions,
    maxAge: 600,
  });
  url.search = new URLSearchParams({
    client_id: creds.client_id,
    redirect_uri: origin() + "/api/os/oauth/" + p,
    response_type: "code",
    state,
    ...(p === "notion" ? { owner: "user" } : {}),
    ...(p === "gmail"
      ? {
          scope: "https://www.googleapis.com/auth/gmail.readonly",
          access_type: "offline",
          prompt: "consent",
        }
      : {}),
    ...(p === "readai"
      ? { scope: "openid email offline_access meeting:read" }
      : {}),
    // GitHub App permissions come from the App's own registration + installation,
    // not an OAuth scope param — no scope is sent for github.
    ...(["gmail", "readai"].includes(p)
      ? {
          code_challenge: Buffer.from(digest(verifier), "hex").toString(
            "base64url",
          ),
          code_challenge_method: "S256",
        }
      : {}),
  }).toString();
  return url.toString();
}
export async function finishOAuth(user: string, p: Provider, url: URL) {
  gate(p);
  const state = url.searchParams.get("state"),
    code = url.searchParams.get("code"),
    browser = (await cookies()).get("product-os-connect")?.value;
  if (!state || !code || !browser) throw Error("unauthorized");
  const encrypted = await consumeFlow(
    (sql, values) => db().query(sql, values),
    digest(state),
    digest(browser),
    p,
    user,
  );
  const { verifier } = unseal<{ verifier: string }>(encrypted, user + ":" + p);
  const value = await exchange(p, {
    grant_type: "authorization_code",
    code,
    redirect_uri: origin() + "/api/os/oauth/" + p,
    ...(["gmail", "readai"].includes(p) ? { code_verifier: verifier } : {}),
  });
  if (typeof value.access_token !== "string") throw Error("unauthorized");
  const tokens: Tokens = {
    access_token: value.access_token,
    refresh_token: value.refresh_token,
    scope: value.scope,
    expires_at: value.expires_in
      ? Date.now() + value.expires_in * 1000
      : undefined,
  };
  await db().query(
    "INSERT INTO connections(user_id,provider,encrypted_tokens,status) VALUES($1,$2,$3,'connected') ON CONFLICT(user_id,provider) DO UPDATE SET encrypted_tokens=EXCLUDED.encrypted_tokens,status='connected',last_error=NULL",
    [user, p, seal(tokens, user + ":" + p)],
  );
  await audit(user, "connection.authorized", { provider: p });
  (await cookies()).delete("product-os-connect");
}
export async function token(user: string, p: Provider) {
  gate(p);
  return tx(async (c) => {
    const { rows } = await c.query(
      "SELECT encrypted_tokens FROM connections WHERE user_id=$1 AND provider=$2 AND status='connected' FOR UPDATE",
      [user, p],
    );
    if (!rows[0]?.encrypted_tokens) throw Error("unauthorized");
    let tokens = unseal<Tokens>(rows[0].encrypted_tokens, user + ":" + p);
    if (tokens.expires_at && tokens.expires_at < Date.now() + 60000) {
      if (!tokens.refresh_token) throw Error("unauthorized");
      const next = await exchange(p, {
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      });
      if (typeof next.access_token !== "string") throw Error("unauthorized");
      tokens = {
        ...tokens,
        access_token: next.access_token,
        refresh_token: next.refresh_token || tokens.refresh_token,
        expires_at: Date.now() + (next.expires_in || 600) * 1000,
      };
      await c.query(
        "UPDATE connections SET encrypted_tokens=$3 WHERE user_id=$1 AND provider=$2",
        [user, p, seal(tokens, user + ":" + p)],
      );
    }
    return tokens.access_token;
  });
}
export async function disconnect(user: string, p: Provider) {
  const { rows } = await db().query(
    "SELECT encrypted_tokens FROM connections WHERE user_id=$1 AND provider=$2",
    [user, p],
  );
  let remoteRevoked = false;
  // Remove local access first. A failed remote revocation is reported without re-enabling access.
  await db().query(
    "UPDATE connections SET encrypted_tokens=NULL,status='disconnected',last_error=NULL WHERE user_id=$1 AND provider=$2",
    [user, p],
  );
  if (rows[0]?.encrypted_tokens) {
    const tokens = unseal<Tokens>(rows[0].encrypted_tokens, user + ":" + p);
    try {
      if (p === "gmail") {
        await jsonFetch(
          "https://oauth2.googleapis.com/revoke",
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              token: tokens.refresh_token || tokens.access_token,
            }),
          },
          p,
        );
        remoteRevoked = true;
      }
      if (p === "notion") {
        const creds = credentials(p);
        await jsonFetch(
          "https://api.notion.com/v1/oauth/revoke",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization:
                "Basic " +
                Buffer.from(
                  creds.client_id + ":" + creds.client_secret,
                ).toString("base64"),
            },
            body: JSON.stringify({ token: tokens.access_token }),
          },
          p,
        );
        remoteRevoked = true;
      }
      if (p === "github") {
        const creds = credentials(p);
        await jsonFetch(
          `https://api.github.com/applications/${creds.client_id}/token`,
          {
            method: "DELETE",
            headers: {
              "Content-Type": "application/json",
              Authorization:
                "Basic " +
                Buffer.from(
                  creds.client_id + ":" + creds.client_secret,
                ).toString("base64"),
            },
            body: JSON.stringify({ access_token: tokens.access_token }),
          },
          p,
        );
        remoteRevoked = true;
      }
    } catch {
      /* Do not log credentials or provider bodies. */
    }
  }
  await audit(user, "connection.disconnected", { provider: p, remoteRevoked });
  return {
    remoteRevoked,
    message: remoteRevoked
      ? "Local credentials removed; provider token revoked."
      : "Local credentials removed. Also revoke the app in the provider account settings; remote revocation was not confirmed.",
  };
}
