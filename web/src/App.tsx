import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { api, type GroupSummary, useJobs } from "./api";
import { Dialog } from "./components/Dialog";
import { useSelection } from "./selection";

function StatusPill() {
  const jobs = useJobs().data;
  const qc = useQueryClient();
  // When analysis finishes work, refresh views that show results.
  const done = jobs?.counts.done ?? 0;
  const prev = useRef(done);
  useEffect(() => {
    if (done !== prev.current) {
      prev.current = done;
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "/jobs" && q.queryKey[0] !== "/metrics" });
    }
  }, [done, qc]);
  if (!jobs) return null;
  const active = jobs.counts.running + jobs.counts.queued;
  const analyzed = Object.values(jobs.coverage).reduce((a, b) => a + (b ?? 0), 0);
  let text = `${analyzed} of ${jobs.films} films analyzed`;
  if (jobs.scanning) text = "Scanning libraries…";
  else if (jobs.paused && active) text = `Paused · ${active} waiting`;
  else if (active) text = `Analyzing · ${active} to go`;
  const share = jobs.films ? analyzed / jobs.films : 0;
  return (
    <Link to="/status" className="status-pill" title="Analysis status">
      {(active > 0 || jobs.scanning) && !jobs.paused && <span className="pulse" />}
      <span>{text}</span>
      {jobs.failed.length > 0 && <span style={{ color: "var(--critical)" }}>· {jobs.failed.length} failed</span>}
      {active > 0 && (
        <span className="progress bar" aria-hidden>
          <div style={{ width: `${share * 100}%` }} />
        </span>
      )}
    </Link>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<string | undefined>(document.documentElement.dataset.theme);
  const next = theme === "light" ? "dark" : theme === "dark" ? undefined : "light";
  const label = theme === "light" ? "Light" : theme === "dark" ? "Dark" : "Auto";
  return (
    <button
      type="button"
      className="btn ghost small"
      title={`Theme: ${label} (click for ${next ?? "auto"})`}
      onClick={() => {
        if (next) {
          document.documentElement.dataset.theme = next;
          localStorage.setItem("chiaro.theme", next);
        } else {
          delete document.documentElement.dataset.theme;
          localStorage.removeItem("chiaro.theme");
        }
        setTheme(next);
      }}
    >
      ◐ {label}
    </button>
  );
}

function SaveCollection({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  return (
    <Dialog title="Save as collection" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const g = await api<GroupSummary>("/groups", { method: "POST", json: { name: name.trim(), film_ids: ids } });
            qc.invalidateQueries();
            onClose();
            navigate(`/groups/${g.id}`);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <div className="field">
          <label htmlFor="cname">Name</label>
          <input id="cname" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <span className="hint">{ids.length} films, in the order you selected them.</span>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function SelectionBar() {
  const sel = useSelection();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  if (sel.ids.length === 0) return null;
  return (
    <div className="selection-bar" role="region" aria-label="Selection">
      <strong>{sel.ids.length}</strong>
      <span className="muted">selected</span>
      <button
        type="button"
        className="btn primary"
        disabled={sel.ids.length < 2}
        title={sel.ids.length < 2 ? "Select at least two films" : undefined}
        onClick={() => navigate(`/compare?ids=${sel.ids.slice(0, 12).join(",")}`)}
      >
        Compare{sel.ids.length > 12 ? " first 12" : ""}
      </button>
      <button type="button" className="btn" onClick={() => setSaving(true)}>
        Save as collection
      </button>
      <button type="button" className="btn ghost" onClick={sel.clear}>
        Clear
      </button>
      {saving && <SaveCollection ids={sel.ids} onClose={() => setSaving(false)} />}
    </div>
  );
}

export function App() {
  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden />
          Chiaro
        </Link>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" end>
            Library
          </NavLink>
          <NavLink to="/groups">Groups</NavLink>
          <NavLink to="/atlas">Style map</NavLink>
          <NavLink to="/trends">Patterns</NavLink>
          <NavLink to="/compare">Compare</NavLink>
        </nav>
        <span className="spacer" />
        <StatusPill />
        <ThemeToggle />
      </header>
      <main className="content">
        <Outlet />
      </main>
      <SelectionBar />
    </div>
  );
}
