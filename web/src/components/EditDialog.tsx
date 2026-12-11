import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type FilmDetail } from "../api";
import { Dialog } from "./Dialog";

/** Edit a film's title, year, directors and franchise. Owner values survive rescans and matches. */
export function EditDialog({ film, onClose }: { film: FilmDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(film.title);
  const [original, setOriginal] = useState(film.original_title ?? "");
  const [year, setYear] = useState(film.year ? String(film.year) : "");
  const [directors, setDirectors] = useState(film.directors.join(", "));
  const [franchises, setFranchises] = useState(film.franchises.map((f) => f.name).join(", "));
  const [error, setError] = useState<string | null>(null);
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  return (
    <Dialog title="Edit film details" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(`/films/${film.id}`, {
              method: "PATCH",
              json: {
                title: title.trim(),
                original_title: original.trim() || null,
                year: year.trim() ? Number(year) : null,
                directors: list(directors),
                franchises: list(franchises),
              },
            });
            qc.invalidateQueries();
            onClose();
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <div className="field">
          <label htmlFor="f-title">Title</label>
          <input id="f-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="f-orig">Original title</label>
          <input id="f-orig" className="input" value={original} onChange={(e) => setOriginal(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="f-year">Year</label>
          <input id="f-year" className="input num" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="f-dir">Directors</label>
          <input id="f-dir" className="input" value={directors} onChange={(e) => setDirectors(e.target.value)} />
          <span className="hint">Comma-separated. Each director gets a group.</span>
        </div>
        <div className="field">
          <label htmlFor="f-fr">Franchises / collections</label>
          <input id="f-fr" className="input" value={franchises} onChange={(e) => setFranchises(e.target.value)} />
          <span className="hint">Your edits are kept over folder names and sidecar files on every rescan.</span>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!title.trim()}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

