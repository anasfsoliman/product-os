export const dynamic = "force-dynamic";
import { privateMode } from "@/server/config";
export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; reference?: string }> }) {
  const { error, reference } = await searchParams;
  const messages: Record<string,string> = {
    login_session_missing: "Your login session was lost. Start again in this browser with cookies enabled.",
    login_session_expired: "This login expired or was already used. Start a new sign-in.",
    login_account_not_allowed: "This Google account is not allowed to access this workspace. Use your approved account.",
    google_token_exchange_failed: "Google could not complete the login exchange. The app administrator needs to check the OAuth credentials and server logs.",
  };

  return (
    <main className="sign-in panel">
      <h1>Product OS</h1>
      <a className="btn primary" href="/demo">Try Demo</a>
      {error && <div role="alert"><p>{messages[error] || "Sign-in could not be completed. Start a new sign-in or share the reference below with the administrator."}</p>{reference && <p>Reference: {reference}</p>}</div>}
      <p>Private workspace. Only explicitly allowed accounts can sign in.</p>
      {privateMode() && process.env.AUTH_APPROVED === "true" ? (
        <a className="btn primary" href="/api/auth/start">
          Sign in with Google
        </a>
      ) : (
        <p>
          Private deployment is awaiting authentication configuration and
          approval. No accounts are connected.
        </p>
      )}
      <p>
        Authentication uses identity and email only. Gmail access is a separate
        approval.
      </p>
    </main>
  );
}
