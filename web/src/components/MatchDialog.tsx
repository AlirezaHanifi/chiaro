import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type FilmDetail, type MatchCandidate } from "../api";
import { Dialog } from "./Dialog";

/** Look a film up on Wikidata and pick the right record: standard title, original title, year,
 * directors. Only the search text leaves this computer. */
export function MatchDialog({ film, onClose }: { film: FilmDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState(film.title);
  const [year, setYear] = useState(film.year ? String(film.year) : "");
  const [cands, setCands] = useState<MatchCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q });
      if (year.trim()) params.set("year", year.trim());
      const res = await api<{ candidates: MatchCandidate[] }>(`/films/${film.id}/matches?${params}`);
      setCands(res.candidates);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: search once on open
  useEffect(() => {
    void search();
  }, []);

  const choose = async (c: MatchCandidate) => {
    await api(`/films/${film.id}/match`, { method: "PUT", json: { candidate: c } });
    qc.invalidateQueries();
    onClose();
  };
  const clear = async () => {
    await api(`/films/${film.id}/match`, { method: "DELETE" });
    qc.invalidateQueries();
    onClose();
  };

  return (
    <Dialog title="Match with Wikidata" onClose={onClose}>
      <p className="faint small">
        Gives this film its standard title, original title, year and directors. Values you typed yourself or that come from an
        NFO file are kept. Only the title below is sent to wikidata.org.
      </p>
      <form
        className="row"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Title to search" />
        <input className="input num" value={year} onChange={(e) => setYear(e.target.value)} placeholder="Year" aria-label="Year" style={{ width: 80 }} />
        <button className="btn" disabled={busy || !q.trim()}>
          {busy ? "…" : "Search"}
        </button>
      </form>
      {error && <p className="error small">{error}</p>}
      <ul className="match-list" aria-busy={busy}>
        {cands?.length === 0 && <li className="muted small">No films found. Try the original title, or no year.</li>}
        {cands?.map((c) => (
          <li key={c.id}>
            <button type="button" className="match-item" onClick={() => choose(c)}>
              <span className="grow">
                <strong>{c.title}</strong> {c.year && <span className="muted">({c.year})</span>}
                {c.original_title && c.original_title !== c.title && <span className="muted"> · {c.original_title}</span>}
                <span className="faint small" style={{ display: "block" }}>
                  {[c.directors.length ? `dir. ${c.directors.join(", ")}` : null, c.description].filter(Boolean).join(" · ")}
                </span>
              </span>
              {c.score >= 90 && <span className="chip">best match</span>}
            </button>
            <a className="faint small" href={c.url} target="_blank" rel="noreferrer">
              view
            </a>
          </li>
        ))}
      </ul>
      <div className="row" style={{ marginTop: 14 }}>
        {film.external ? (
          <button type="button" className="btn ghost small" onClick={clear}>
            Remove the current match
          </button>
        ) : (
          <span />
        )}
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
