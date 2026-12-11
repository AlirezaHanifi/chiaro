import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type MatchCandidate, type SeriesMatches, type SeriesMatchResult } from "../api";
import { Dialog } from "./Dialog";

const wikidataUrl = (externalId: string) => `https://www.wikidata.org/wiki/${externalId.replace(/^wikidata:/, "")}`;

/** Find the show's Wikidata record. Choosing one fetches its episodes (a few seconds). */
export function SeriesMatchDialog({ groupId, name, onClose }: { groupId: number; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState(name);
  const [cands, setCands] = useState<MatchCandidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SeriesMatchResult | null>(null);

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      const res = await api<SeriesMatches>(`/groups/${groupId}/matches?${new URLSearchParams({ q })}`);
      setCands(res.candidates);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: search once on open
  useEffect(() => {
    void search();
  }, []);

  const choose = async (c: MatchCandidate) => {
    setApplying(c.id);
    setError(null);
    try {
      const res = await api<SeriesMatchResult>(`/groups/${groupId}/match`, { method: "PUT", json: { candidate: c } });
      setDone(res);
      qc.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setApplying(null);
    }
  };

  if (done) {
    return (
      <Dialog title="Matched with Wikidata" onClose={onClose}>
        <p>
          {done.episodes > 0
            ? `Wikidata knew ${done.episodes} episode${done.episodes === 1 ? "" : "s"} of this show. They now have their names, air years and directors.`
            : "The show is matched, but Wikidata has no episode records for it, so episode names and directors stay empty."}
        </p>
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  const busy = applying !== null;
  return (
    <Dialog title="Match series with Wikidata" onClose={busy ? () => {} : onClose}>
      <p className="faint small">
        Gives the show's episodes their names, air years and directors. Values you typed yourself or that come from an NFO file are
        kept. Only the title below is sent to wikidata.org.
      </p>
      <form
        className="row"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Show title to search" disabled={busy} />
        <button className="btn" disabled={searching || busy || !q.trim()}>
          {searching ? "…" : "Search"}
        </button>
      </form>
      {error && <p className="error small">{error}</p>}
      {(busy || searching) && (
        <p className="muted small" role="status">
          {busy ? "Fetching the episodes from Wikidata, this takes a few seconds…" : "Searching Wikidata…"}
        </p>
      )}
      <ul className="match-list" aria-busy={searching || busy}>
        {cands?.length === 0 && <li className="muted small">No series found. Try the original title.</li>}
        {cands?.map((c) => (
          <li key={c.id}>
            <button type="button" className="match-item" disabled={busy} onClick={() => choose(c)}>
              <span className="grow">
                <strong>{c.title}</strong> {c.year && <span className="muted">({c.year})</span>}
                {c.original_title && c.original_title !== c.title && <span className="muted"> · {c.original_title}</span>}
                <span className="faint small" style={{ display: "block" }}>
                  {[c.directors.length ? `dir. ${c.directors.join(", ")}` : null, c.description, c.sitelinks ? `${c.sitelinks} wiki pages` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="chip">{applying === c.id ? "Matching…" : "Use this"}</span>
            </button>
            <a className="faint small" href={c.url} target="_blank" rel="noreferrer">
              view
            </a>
          </li>
        ))}
      </ul>
      <div className="row" style={{ marginTop: 14 }}>
        <span className="grow" />
        <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

/** The series page's match state: a link to the record, or a notice with Find match. */
export function SeriesMatchBar({ groupId, name, externalId }: { groupId: number; name: string; externalId: string | null }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matched = !!externalId && externalId.startsWith("wikidata:");
  const unmatch = async () => {
    setError(null);
    try {
      await api(`/groups/${groupId}/match`, { method: "DELETE" });
      qc.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className={`series-match row wrap${matched ? "" : " missing"}`}>
      {matched ? (
        <>
          <span className="chip ok">
            Matched to{" "}
            <a href={wikidataUrl(externalId)} target="_blank" rel="noreferrer">
              Wikidata
            </a>
          </span>
          <button type="button" className="btn ghost small" onClick={unmatch}>
            Unmatch
          </button>
        </>
      ) : (
        <>
          <span className="muted small">No online record yet: episode titles and directors are missing.</span>
          <button type="button" className="btn small" onClick={() => setOpen(true)}>
            Find match
          </button>
        </>
      )}
      {error && <span className="error small">{error}</span>}
      {open && <SeriesMatchDialog groupId={groupId} name={name} onClose={() => setOpen(false)} />}
    </div>
  );
}
