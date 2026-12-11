import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type FilmDetail, type Health, type MatchProgress, type ReviewRow, type Settings, useApi } from "../api";
import { Dialog } from "./Dialog";
import { EditDialog } from "./EditDialog";
import { FolderBrowser } from "./FolderBrowser";
import { MatchDialog } from "./MatchDialog";

interface AddResult {
  added: { id: number; path: string; included?: boolean }[];
  already: { id: number; path: string; covered_by: string | null }[];
  errors: { path: string; error: string }[];
  review: ReviewRow[];
}

const SOURCE: Record<string, string> = {
  filename: "from the file name",
  probe: "from the file",
  folder: "from the folder name",
  nfo: "from an NFO file",
  online: "from Wikidata",
  user: "edited by you",
};

/** The one way in: a button that opens the in-app browser, then a review of what was found. */
export function AddFilmsButton({ label = "Add films…", className = "btn primary" }: { label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <AddFilmsDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function AddFilmsDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const health = useApi<Health>("/health", { staleTime: 60_000 });
  const [result, setResult] = useState<AddResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (paths: string[]) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<AddResult>("/libraries", { method: "POST", json: { paths, review: true } });
      setResult(res);
      qc.invalidateQueries();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const system = async () => {
    setError(null);
    try {
      const res = await api<{ paths?: string[] }>("/folders/pick?kind=files", { method: "POST" });
      if (res.paths?.length) await add(res.paths);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog title={result ? "Check what was found" : "Add films"} onClose={onClose}>
      {!result && (
        <>
          <p className="muted small" style={{ marginTop: -4, marginBottom: 12 }}>
            Tick whole folders (watched for new films), single films, or both. They can be anywhere: other folders, external
            drives. Chiaro only reads them: they are never copied or changed, and Chiaro's own data lives in{" "}
            <code style={{ wordBreak: "break-all" }}>{health.data?.data_dir ?? "its data folder"}</code>.
          </p>
          {busy ? (
            <div className="add-films busy">
              <p className="muted">Looking through your selection…</p>
            </div>
          ) : (
            <FolderBrowser
              onChoose={add}
              onCancel={onClose}
              extra={
                health.data?.folders.dialog ? (
                  <button type="button" className="btn ghost small" onClick={system} title="Use the system's file dialog instead">
                    System dialog…
                  </button>
                ) : null
              }
            />
          )}
          {error && <p className="error small">{error}</p>}
        </>
      )}
      {result && <Review result={result} onClose={onClose} onMore={() => setResult(null)} />}
    </Dialog>
  );
}

function Review({ result, onClose, onMore }: { result: AddResult; onClose: () => void; onMore: () => void }) {
  const qc = useQueryClient();
  const ids = [...new Set([...result.added, ...result.already].map((a) => a.id))].join(",");
  const prog = useApi<MatchProgress>("/match", { refetchInterval: (q) => (q.state.data?.running ? 1000 : false) });
  const matching = !!prog.data?.running;
  const rows = useApi<ReviewRow[]>(`/libraries/review?ids=${ids}`, {
    initialData: result.review,
    refetchInterval: matching ? 1500 : false,
    enabled: ids.length > 0,
  });
  const settings = useApi<Settings>("/settings");
  const [always, setAlways] = useState(false);
  useEffect(() => {
    if (!matching) qc.invalidateQueries({ queryKey: [`/libraries/review?ids=${ids}`] });
  }, [matching, ids, qc]);

  const list = rows.data ?? [];
  const films = list.filter((r) => !r.ignored);
  const left = list.filter((r) => r.ignored);
  const toCheck = films.filter((r) => r.episode == null && r.match === null);
  const unsure = films.filter((r) => r.match?.state === "unsure").length;
  const matched = films.filter((r) => r.match?.state === "matched").length;
  const shows = new Set(films.filter((r) => r.episode != null).map((r) => r.title?.replace(/\s+S\d+E\d+$/, "")));

  const lookUp = async () => {
    if (always && !settings.data?.match_online) await api("/settings", { method: "PATCH", json: { match_online: true } });
    await api("/match", { method: "POST", json: { ids: toCheck.map((r) => r.film_id), retry: false } });
    qc.invalidateQueries({ queryKey: ["/match"] });
  };
  const refresh = () => qc.invalidateQueries();

  const nEpisodes = films.filter((r) => r.episode != null).length;
  const nFilms = films.length - nEpisodes;
  const parts = [
    nFilms > 0 && `${nFilms} film${nFilms === 1 ? "" : "s"}`,
    nEpisodes > 0 && `${nEpisodes} episode${nEpisodes === 1 ? "" : "s"} of ${[...shows].join(", ")}`,
  ].filter(Boolean);

  return (
    <div className="add-films">
      <p className="review-summary">
        {films.length ? <strong>Found {parts.join(" and ")}.</strong> : <strong>No films found.</strong>}{" "}
        {left.length > 0 && <span className="muted">{left.length} left out (below). </span>}
        {result.already.length > 0 && <span className="muted">Some of it was already in Chiaro. </span>}
        {result.errors.map((e) => (
          <span key={e.path} className="error small" style={{ display: "block" }}>
            {e.path}: {e.error}
          </span>
        ))}
      </p>

      {toCheck.length > 0 && !matching && (
        <div className="lookup">
          <div className="grow">
            <strong>Check the titles on Wikidata?</strong>
            <p className="small muted">
              Gets the standard title, original title, year and director of {toCheck.length === 1 ? "this film" : `these ${toCheck.length} films`}. Only the titles are
              sent; Wikidata is free and needs no account. Films it can't place stay as they are.
            </p>
            {!settings.data?.match_online && (
              <label className="row small" style={{ marginTop: 6 }}>
                <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> Always check new films
              </label>
            )}
          </div>
          <button type="button" className="btn primary" onClick={lookUp}>
            Check titles
          </button>
        </div>
      )}
      {matching && prog.data && (
        <p className="lookup muted">
          Checking titles on Wikidata… {prog.data.done} of {prog.data.total}
        </p>
      )}
      {(matched > 0 || unsure > 0) && !matching && (
        <p className="small muted" style={{ margin: "6px 0" }}>
          {matched > 0 && `${matched} matched. `}
          {unsure > 0 && `${unsure} with no clear match: pick the right one, or keep the name as it is.`}
        </p>
      )}

      <ul className="review-list">
        {films.map((r) => (
          <ReviewItem key={r.media_id} r={r} onChange={refresh} />
        ))}
      </ul>
      {left.length > 0 && (
        <details className="review-left">
          <summary>
            Left out: {left.length} video{left.length === 1 ? "" : "s"}
          </summary>
          <ul className="review-list">
            {left.map((r) => (
              <li key={r.media_id} className="review-item">
                <div className="grow">
                  <div className="mono small">{r.file}</div>
                  <div className="faint small">
                    {r.explanation}
                    {r.duration ? ` · ${r.duration < 90 ? `${Math.round(r.duration)} s` : `${Math.round(r.duration / 60)} min`}` : ""}
                  </div>
                </div>
                {r.ignored !== "unreadable" && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={async () => {
                      await api(`/media/${r.media_id}/include`, { method: "POST" });
                      await api("/scan", { method: "POST", json: {} }).catch(() => undefined);
                      refresh();
                    }}
                  >
                    Add anyway
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="row" style={{ marginTop: 16 }}>
        <button type="button" className="btn ghost" onClick={onMore}>
          Add more…
        </button>
        <span className="grow faint small">Analysis runs in the background; you can close this.</span>
        <button type="button" className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

function ReviewItem({ r, onChange }: { r: ReviewRow; onChange: () => void }) {
  const [dialog, setDialog] = useState<null | "edit" | "match">(null);
  const film = useApi<FilmDetail>(`/films/${r.film_id}`, { enabled: dialog !== null && r.film_id != null });
  const titleFrom = SOURCE[r.provenance.title ?? ""] ?? "";
  const m = r.match;
  return (
    <li className="review-item">
      <div className="grow" style={{ minWidth: 0 }}>
        <div>
          {r.film_id ? (
            <Link to={`/films/${r.film_id}`} className="review-title">
              {r.title}
            </Link>
          ) : (
            r.title
          )}
          {r.year && <span className="muted"> ({r.year})</span>}
          {r.directors.length > 0 && <span className="muted"> · {r.directors.join(", ")}</span>}
        </div>
        <div className="faint small review-file" title={r.path}>
          {r.file} → title {titleFrom}
        </div>
      </div>
      <span className="review-state">
        {r.episode != null ? (
          <span className="chip">episode</span>
        ) : m?.state === "matched" ? (
          <a className="chip ok" href={m.url} target="_blank" rel="noreferrer" title="Matched on Wikidata">
            ✓ Wikidata
          </a>
        ) : m?.state === "unsure" ? (
          <span className="chip warn">no clear match</span>
        ) : (
          <span className="chip faint-chip">not checked</span>
        )}
      </span>
      <div className="row" style={{ gap: 4 }}>
        {r.episode == null && (
          <button type="button" className="btn small ghost" onClick={() => setDialog("match")}>
            {m?.state === "matched" ? "Change" : "Find match"}
          </button>
        )}
        <button type="button" className="btn small ghost" onClick={() => setDialog("edit")}>
          Edit
        </button>
        <button
          type="button"
          className="btn small ghost danger"
          title="Leave this video out of Chiaro (the file is not touched)"
          onClick={async () => {
            await api(`/media/${r.media_id}/exclude`, { method: "POST" });
            onChange();
          }}
        >
          Leave out
        </button>
      </div>
      {dialog && film.data && (
        <>
          {dialog === "edit" && (
            <EditDialog
              film={film.data}
              onClose={() => {
                setDialog(null);
                onChange();
              }}
            />
          )}
          {dialog === "match" && (
            <MatchDialog
              film={film.data}
              onClose={() => {
                setDialog(null);
                onChange();
              }}
            />
          )}
        </>
      )}
    </li>
  );
}
