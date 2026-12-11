import { useEffect, useState } from "react";
import { type FilmCard, type Group, type GroupSummary, useApi } from "../api";
import { filmLabel, seasonOf } from "../lib/format";

const optionStyle = { width: "100%", justifyContent: "flex-start", height: 30 } as const;

/** The seasons of a show and the show as a whole, as picks of many episodes at once. */
function ShowOptions({ group, exclude, onPickMany, done }: { group: GroupSummary; exclude: number[]; onPickMany: (ids: number[]) => void; done: () => void }) {
  const g = useApi<Group>(`/groups/${group.id}`);
  const eps = (g.data?.films ?? []).filter((f) => f.tier && !exclude.includes(f.id));
  if (eps.length < 2) return null;
  const bySeason = new Map<number, number[]>();
  for (const f of eps) {
    const n = f.season ?? seasonOf(f.title) ?? 0;
    bySeason.set(n, [...(bySeason.get(n) ?? []), f.id]);
  }
  const seasons = [...bySeason.entries()].sort((a, b) => a[0] - b[0]);
  const pick = (label: string, ids: number[]) => (
    <li key={label}>
      <button
        type="button"
        role="option"
        aria-selected={false}
        className="btn ghost"
        style={optionStyle}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onPickMany(ids);
          done();
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
      </button>
    </li>
  );
  return (
    <>
      {seasons.length > 1 && seasons.filter(([n]) => n > 0).map(([n, ids]) => pick(`${group.name} · Season ${n} · ${ids.length} episode${ids.length === 1 ? "" : "s"}`, ids))}
      {pick(`${group.name} · all ${eps.length} episodes`, eps.map((f) => f.id))}
    </>
  );
}

/**
 * Search the library and pick a film (used to add films to a comparison or a collection). With
 * `onPickMany`, shows and their seasons are offered too: picking one adds all of its analyzed episodes.
 */
export function FilmPicker({
  exclude,
  onPick,
  onPickMany,
  placeholder = "Add a film…",
}: {
  exclude: number[];
  onPick: (f: FilmCard) => void;
  onPickMany?: (ids: number[]) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200);
    return () => clearTimeout(t);
  }, [text]);
  const res = useApi<{ films: FilmCard[] }>(open ? `/films?status=analyzed&sort=title${q ? `&q=${encodeURIComponent(q)}` : ""}` : null);
  const shows = useApi<GroupSummary[]>(open && onPickMany && q.length >= 2 ? "/groups?kind=franchise" : null);
  const matching = (shows.data ?? []).filter((g) => g.series && g.analyzed >= 2 && g.name.toLowerCase().includes(q.toLowerCase())).slice(0, 3);
  const options = (res.data?.films ?? []).filter((f) => !exclude.includes(f.id)).slice(0, 12);
  const close = () => setText("");
  return (
    <div style={{ position: "relative" }}>
      <input
        className="input"
        style={{ width: 280 }}
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        value={text}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setText(e.target.value)}
      />
      {open && (options.length > 0 || matching.length > 0) && (
        <ul
          className="plain panel"
          role="listbox"
          style={{ position: "absolute", top: 36, left: 0, zIndex: 40, width: 340, padding: 4, maxHeight: 360, overflow: "auto" }}
        >
          {onPickMany && matching.map((g) => <ShowOptions key={g.id} group={g} exclude={exclude} onPickMany={onPickMany} done={close} />)}
          {options.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="btn ghost"
                style={optionStyle}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(f);
                  setText("");
                }}
              >
                <span className="palette-dots" aria-hidden>
                  {f.palette.slice(0, 3).map((s) => (
                    <span key={s.hex} style={{ background: s.hex }} />
                  ))}
                </span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{filmLabel(f)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
