"use client";
export default function WorkspaceError({ reset }: { reset: () => void }) {
  return (
    <main className="sign-in">
      <h1>Workspace could not load</h1>
      <p>
        Your saved records have not been reset. Retry, or ask the administrator
        to review the server logs.
      </p>
      <button className="btn primary" onClick={reset}>
        Retry
      </button>
    </main>
  );
}
