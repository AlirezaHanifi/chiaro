import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type Health, type IgnoredFile, type Library, type MatchProgress, type Settings, type Storage, useApi, useJobs } from "../api";
import { Dialog } from "../components/Dialog";
import { filmLabel, relativeTime } from "../lib/format";
import { AddLibrary } from "./Library";

function Count({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="tile">
      <span className="label">{label}</span>
      <span className="value tabular" style={tone ? { color: tone } : undefined}>
        {value}
      </span>
    </div>
  );
}

function MatchNow() {
  const prog = useApi<MatchProgress>("/match", { refetchInterval: (q) => (q.state.data?.running ? 1000 : false) });
  const qc = useQueryClient();
  const p = prog.data;
  const start = async (retry: boolean) => {
    await api("/match", { method: "POST", json: { retry } });
    qc.invalidateQueries({ queryKey: ["/match"] });
  };
  useEffect(() => {
    if (p && !p.running && p.done > 0) qc.invalidateQueries({ queryKey: ["/films"] });
  }, [p, qc]);
  return (
    <div className="row wrap" style={{ marginTop: 6 }}>
      <button type="button" className="btn small" disabled={p?.running} onClick={() => start(false)}>
        {p?.running ? `Matching ${p.done}/${p.total}…` : "Match all films now"}
      </button>
      {p && !p.running && p.unsure > 0 && (
        <button type="button" className="btn small ghost" onClick={() => start(true)}>
          Retry unsure
        </button>
      )}
      {p && p.done > 0 && (
        <span className="faint small">
          {p.matched} matched, {p.unsure} unsure (pick them on the film page)
        </span>
      )}
      {p?.error && <span className="error small">{p.error}</span>}
    </div>
  );
}

function SourceRow({ l }: { l: Library }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const ignored = useApi<IgnoredFile[]>(`/libraries/${l.id}/ignored`, { enabled: open });
  const remove = async (forget: boolean) => {
    await api(`/libraries/${l.id}${forget ? "?forget=true" : ""}`, { method: "DELETE" });
    setRemoving(false);
    qc.invalidateQueries();
  };
  return (
    <div style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
      <div className="row">
        <span className="chip" title={l.kind === "file" ? "A film added on its own" : "A folder, watched for new films"}>
          {l.kind === "file" ? "film" : "folder"}
        </span>
        <span className="grow" style={{ wordBreak: "break-all" }}>
          {l.path}
        </span>
        <button type="button" className="btn small ghost danger" onClick={() => setRemoving(true)}>
          Remove
        </button>
      </div>
      <p className="faint small">
        {l.reachable ? "" : "⚠ not reachable (drive unplugged?) · "}
        {l.files} film{l.files === 1 ? "" : "s"}
        {l.ignored > 0 && (
          <>
            {" · "}
            <button type="button" className="linklike" onClick={() => setOpen(!open)} aria-expanded={open}>
              {l.ignored} ignored {open ? "▴" : "▾"}
            </button>
          </>
        )}
        {l.offline ? ` · ${l.offline} offline` : ""} · scanned {relativeTime(l.last_scan_at)}
      </p>
      {open && (
        <ul className="ignored-list">
          {ignored.data?.map((f) => (
            <li key={f.id} className="row">
              <span className="grow" title={f.path}>
                {f.name}
                <span className="faint small">
                  {" "}
                  · {f.explanation}
                  {f.duration ? ` (${f.duration < 90 ? `${Math.round(f.duration)} s` : `${Math.round(f.duration / 60)} min`})` : ""}
                </span>
              </span>
              {f.reason !== "unreadable" && (
                <button
                  type="button"
                  className="btn small"
                  onClick={async () => {
                    await api(`/media/${f.id}/include`, { method: "POST" });
                    qc.invalidateQueries();
                  }}
                >
                  Include
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <Dialog title="Remove from Chiaro?" onClose={() => setRemoving(false)}>
          <p className="muted" style={{ wordBreak: "break-all" }}>
            {l.path}
          </p>
          <p className="small" style={{ marginTop: 10 }}>
            Chiaro stops watching it. Your files are never touched either way.
          </p>
          <div className="stack" style={{ marginTop: 16 }}>
            <button type="button" className="btn primary" onClick={() => remove(false)}>
              Remove, keep its films and results
            </button>
            <span className="faint small">They stay in your library as offline and come back as they were if you add the files again, from any place.</span>
            <button type="button" className="btn danger" onClick={() => remove(true)}>
              Remove and forget its films
            </button>
            <button type="button" className="btn ghost" onClick={() => setRemoving(false)}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function SettingsForm() {
  const settings = useApi<Settings>("/settings");
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (settings.data && !draft) setDraft(settings.data);
  }, [settings.data, draft]);
  if (!draft) return <div className="skeleton" style={{ height: 160 }} />;
  const save = async () => {
    try {
      const s = await api<Settings>("/settings", {
        method: "PATCH",
        json: {
          workers: draft.workers,
          deep_auto: draft.deep_auto,
          min_duration_s: draft.min_duration_s,
          rescan_minutes: draft.rescan_minutes,
          match_online: draft.match_online,
        },
      });
      setDraft(s);
      setMsg("Saved");
      qc.invalidateQueries({ queryKey: ["/settings"] });
      qc.invalidateQueries({ queryKey: ["/jobs"] });
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="field">
        <label htmlFor="s-workers">Parallel analyses</label>
        <div className="row">
          <input
            id="s-workers"
            className="input num"
            type="number"
            min={0}
            max={32}
            value={draft.workers}
            onChange={(e) => setDraft({ ...draft, workers: Number(e.target.value) })}
          />
          <span className="faint small">0 = automatic ({draft.effective_workers} on this machine)</span>
        </div>
      </div>
      <div className="field">
        <label className="row" style={{ color: "var(--ink)", fontSize: 14 }}>
          <input type="checkbox" checked={draft.deep_auto} onChange={(e) => setDraft({ ...draft, deep_auto: e.target.checked })} />
          Run deep analysis automatically after the survey
        </label>
        <span className="hint">Deep analysis samples densely and detects shot changes; it takes several times longer.</span>
      </div>
      <div className="field">
        <label className="row" style={{ color: "var(--ink)", fontSize: 14 }}>
          <input type="checkbox" checked={draft.match_online} onChange={(e) => setDraft({ ...draft, match_online: e.target.checked })} />
          Match titles online (Wikidata)
        </label>
        <span className="hint">
          After each scan, look new films up on Wikidata for their standard title, original title, year and directors. Only titles
          are sent; nothing else leaves this computer. Off by default.
        </span>
        <MatchNow />
      </div>
      <div className="field">
        <label htmlFor="s-min">In folders, ignore videos shorter than (minutes)</label>
        <input
          id="s-min"
          className="input num"
          type="number"
          min={0}
          step="any"
          value={Math.round((draft.min_duration_s / 60) * 100) / 100}
          onChange={(e) => setDraft({ ...draft, min_duration_s: Number(e.target.value) * 60 })}
        />
        <span className="hint">Screens out extras and samples. Episodes (S01E02) and films you add one by one always count.</span>
      </div>
      <div className="field">
        <label htmlFor="s-rescan">Rescan libraries every (minutes)</label>
        <input
          id="s-rescan"
          className="input num"
          type="number"
          min={1}
          max={1440}
          value={draft.rescan_minutes}
          onChange={(e) => setDraft({ ...draft, rescan_minutes: Number(e.target.value) })}
        />
      </div>
      <div className="row">
        <button className="btn primary">Save settings</button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </form>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const SOURCE_TEXT: Record<Storage["source"], string> = {
  flag: "chosen with --data-dir",
  env: "chosen with the CHIARO_DATA_DIR environment variable",
  default: "the default place on this computer",
};

function StoragePanel() {
  const storage = useApi<Storage>("/system/storage", { staleTime: 30_000 });
  const [msg, setMsg] = useState<string | null>(null);
  const s = storage.data;
  if (!s) return <div className="skeleton" style={{ height: 160 }} />;
  const analyses = s.parts.find((p) => p.key === "analyses");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(s.data_dir);
      setMsg("Copied");
    } catch {
      setMsg("Could not copy: select the path and copy it");
    }
  };
  const reveal = async () => {
    try {
      await api("/system/storage/reveal", { method: "POST" });
      setMsg(null);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <>
      <p className="muted small" style={{ marginBottom: 8 }}>
        Everything Chiaro remembers is in this one folder ({SOURCE_TEXT[s.source]}):
      </p>
      <p className="mono" style={{ wordBreak: "break-all", fontFamily: "var(--mono, ui-monospace, monospace)", fontSize: 13 }}>
        {s.data_dir}
      </p>
      <div className="row wrap" style={{ margin: "8px 0 12px" }}>
        <button type="button" className="btn small" onClick={copy}>
          Copy path
        </button>
        {s.reveal.available && (
          <button type="button" className="btn small" onClick={reveal}>
            {s.reveal.label === "file manager" ? "Open folder" : `Show in ${s.reveal.label}`}
          </button>
        )}
        {msg && <span className="faint small">{msg}</span>}
      </div>
      <p className="small" style={{ marginBottom: 6 }}>
        <strong>{formatBytes(s.total_bytes)}</strong> in total
      </p>
      {s.parts.map((p) => (
        <div key={p.key} style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
          <div className="row">
            <span className="grow">
              {p.name} <span className="faint small">{p.path}</span>
            </span>
            <span className="tabular">{formatBytes(p.bytes)}</span>
          </div>
          <p className="faint small">{p.description}</p>
        </div>
      ))}
      <p className="small" style={{ marginTop: 12 }}>
        Your films stay where they are. Chiaro only reads them: it never copies, moves or changes them.
      </p>
      {analyses && analyses.bytes > 0 && (
        <p className="faint small" style={{ marginTop: 6 }}>
          Deleting the analyses frees {formatBytes(analyses.bytes)}, but every film would need to be analyzed again, which takes hours for a big
          library.
        </p>
      )}
      <p className="faint small" style={{ marginTop: 6 }}>
        To keep this data somewhere else (another drive, say), start Chiaro with <code>chiaro --data-dir /new/place</code> or set{" "}
        <code>CHIARO_DATA_DIR</code>. Move the folder there first to keep your results; otherwise Chiaro starts empty.
        {s.source !== "default" && <> The default would be {s.default_dir}.</>}
      </p>
    </>
  );
}

export function StatusView() {
  const jobs = useJobs();
  const libraries = useApi<Library[]>("/libraries");
  const health = useApi<Health>("/health");
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const post = async (path: string, init?: Parameters<typeof api>[1]) => {
    setError(null);
    try {
      await api(path, { method: "POST", ...init });
    } catch (e) {
      setError((e as Error).message);
    }
    qc.invalidateQueries();
  };
  const j = jobs.data;
  const analyzed = j ? Object.values(j.coverage).reduce((a, b) => a + (b ?? 0), 0) : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Status</h1>
          <p className="sub">Libraries, background analysis and settings.</p>
        </div>
        <span className="spacer" />
        {j && (
          <>
            <button type="button" className="btn" disabled={j.scanning} onClick={() => post("/scan")}>
              {j.scanning ? "Scanning…" : "Scan now"}
            </button>
            <button type="button" className="btn" onClick={() => post(j.paused ? "/jobs/resume" : "/jobs/pause")}>
              {j.paused ? "Resume analysis" : "Pause analysis"}
            </button>
          </>
        )}
      </div>
      {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}

      {j && (
        <div className="counts">
          <Count label="Films" value={j.films} />
          <Count label="Analyzed" value={analyzed} />
          <Count label="Deep analysis" value={j.coverage.deep ?? 0} />
          <Count label="Waiting" value={j.counts.queued} />
          <Count label="Running" value={j.counts.running} />
          <Count label="Failed" value={j.counts.failed} tone={j.counts.failed ? "var(--critical)" : undefined} />
        </div>
      )}

      <div className="grid-2 section">
        <section className="panel">
          <h2>Now</h2>
          {j?.paused && <p style={{ color: "var(--warning)", marginBottom: 8 }}>⏸ Analysis is paused.</p>}
          {j && j.running.length === 0 && <p className="muted">Nothing is being analyzed right now.</p>}
          {j?.running.map((r) => (
            <div className="job-row" key={r.id}>
              <Link to={`/films/${r.film.id}`} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {filmLabel(r.film)}
              </Link>
              <span className="badge running">{r.kind}</span>
              <div className="progress" aria-label={`${Math.round((r.progress ?? 0) * 100)}%`}>
                <div style={{ width: `${(r.progress ?? 0) * 100}%` }} />
              </div>
            </div>
          ))}
          {j && j.queued.length > 0 && (
            <>
              <h3 style={{ marginTop: 16, marginBottom: 6 }}>Up next</h3>
              {j.queued.slice(0, 8).map((q) => (
                <div className="job-row" key={q.id}>
                  <Link to={`/films/${q.film.id}`} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {filmLabel(q.film)}
                  </Link>
                  <span className="badge">{q.kind}</span>
                  <span className="faint small">{q.priority >= 1000 ? "prioritized" : ""}</span>
                </div>
              ))}
              {j.counts.queued > 8 && <p className="faint small" style={{ marginTop: 6 }}>and {j.counts.queued - 8} more</p>}
            </>
          )}
          {j && (
            <p className="faint small" style={{ marginTop: 14 }}>
              {(["survey", "deep"] as const)
                .map((t) => {
                  const tp = j.throughput[t];
                  return tp && tp.last_hour ? `${tp.last_hour} ${t} in the last hour (${Math.round(tp.avg_seconds ?? 0)} s each)` : null;
                })
                .filter(Boolean)
                .join(" · ") || "No analyses finished in the last hour."}{" "}
              Workers: {j.workers}.
            </p>
          )}
        </section>

        <section className="panel">
          <h2>Failed</h2>
          {j && j.failed.length === 0 && <p className="muted">No failures.</p>}
          {j?.failed.map((f) => (
            <div key={f.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
              <div className="row">
                <Link to={`/films/${f.film.id}`} className="grow">
                  {filmLabel(f.film)}
                </Link>
                <span className="badge failed">{f.kind}</span>
                <button type="button" className="btn small" onClick={() => post(`/jobs/${f.id}/retry`)}>
                  Retry
                </button>
              </div>
              <p className="faint small" style={{ marginTop: 4, wordBreak: "break-word" }}>
                {f.error} · {f.attempts} attempt{f.attempts === 1 ? "" : "s"}, {relativeTime(f.updated_at)}
              </p>
            </div>
          ))}
        </section>
      </div>

      <section className="panel section" id="storage">
        <h2>Where Chiaro keeps its data</h2>
        <StoragePanel />
      </section>

      <div className="grid-2 section">
        <section className="panel">
          <h2>Where your films are</h2>
          {libraries.data?.map((l) => (
            <SourceRow key={l.id} l={l} />
          ))}
          <div style={{ marginTop: 12 }}>
            <AddLibrary compact />
          </div>
          {j?.last_scan && (
            <p className="faint small" style={{ marginTop: 10 }}>
              Last scan {relativeTime(j.last_scan.finished_at)}: {j.last_scan.added} new, {j.last_scan.changed} changed, {j.last_scan.moved} moved,{" "}
              {j.last_scan.missing} missing, {j.last_scan.enqueued} analyses queued.
              {j.last_scan.errors.length > 0 && <span className="error"> {j.last_scan.errors.length} errors.</span>}
            </p>
          )}
        </section>
        <section className="panel">
          <h2>Settings</h2>
          <SettingsForm />
          {health.data && (
            <p className="faint small" style={{ marginTop: 16, wordBreak: "break-all" }}>
              Chiaro {health.data.version} · FFmpeg {health.data.ffmpeg.found ? health.data.ffmpeg.version : "not found"}
              {" · "}
              <a href="#storage">where is my data?</a>
            </p>
          )}
        </section>
      </div>
    </>
  );
}
