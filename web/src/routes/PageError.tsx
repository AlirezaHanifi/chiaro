import { Link, useRouteError } from "react-router";

/** Shown in place of a page that failed, so the menu and the other pages keep working. */
export function PageError() {
  const err = useRouteError() as Error | undefined;
  return (
    <main className="page">
      <div className="empty" style={{ maxWidth: 560, margin: "60px auto" }}>
        <h2>This page ran into a problem</h2>
        <p className="muted">The rest of Chiaro still works. Reloading usually helps; if not, the details below say what broke.</p>
        <pre className="faint small" style={{ whiteSpace: "pre-wrap", textAlign: "left" }}>{err?.message ?? String(err)}</pre>
        <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            Reload
          </button>
          <Link className="btn" to="/">
            Library
          </Link>
        </div>
      </div>
    </main>
  );
}
