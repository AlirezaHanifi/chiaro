import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type FilmCard, type GroupSummary, type Library, useApi, useMetrics } from "../api";
import { FilmCardView, TierBadge } from "../components/FilmCard";
import { foldShows, isShow, ShowCard } from "../components/ShowCard";
import { AddFilmsButton } from "../components/AddFilms";
import { ShareButton } from "../components/ShareDialog";
import { drawLibraryCard } from "../lib/chartCards";
import { libraryCounts, pickSuperlatives } from "../lib/libraryStats";
import { MetricSelect, MetricTerm } from "../components/MetricTerm";
import { PaletteDots } from "../components/Palette";
import { Strip } from "../components/Strip";
import { filmsApiQuery, type LibraryQuery, parseLibraryQuery } from "../lib/filters";
import { FLAG_TEXT, metricValue } from "../lib/format";
import { useSelection } from "../selection";

const TABLE_METRICS = ["brightness", "contrast", "colorfulness", "saturation", "warmth", "cut_rate"];

/** Adding films: one button that opens the in-app browser and a review of what was found. */
export function AddLibrary({ compact = false }: { compact?: boolean }) {
  return (
    <div className="stack" style={compact ? undefined : { alignItems: "center", marginTop: 18 }}>
      <AddFilmsButton label={compact ? "Add films or folders…" : "Add films…"} />
      {!compact && (
        <p className="faint small" style={{ textAlign: "center", maxWidth: 520 }}>
          Pick folders, single films, or both, from anywhere on this computer or its drives. Chiaro only reads them, and
          keeps their results if you move or delete them.
        </p>
      )}
    </div>
  );
}

function RangeChips({ q, update }: { q: LibraryQuery; update: (fn: (p: URLSearchParams) => void) => void }) {
  const { byKey } = useMetrics();
  return (
    <>
      {q.ranges.map((r) => {
        const def = byKey[r.metric];
        const text =
          r.min != null && r.max != null
            ? `${metricValue(def, r.min)} – ${metricValue(def, r.max)}`
            : r.min != null
              ? `≥ ${metricValue(def, r.min)}`
              : `≤ ${metricValue(def, r.max)}`;
        return (
          <span className="chip" key={r.metric}>
            <MetricTerm metric={r.metric} /> {text}
            <button
              type="button"
              aria-label={`Remove ${def?.name ?? r.metric} filter`}
              onClick={() =>
                update((p) => {
                  p.delete(`min_${r.metric}`);
                  p.delete(`max_${r.metric}`);
                })
              }
            >
              ×
            </button>
          </span>
        );
      })}
    </>
  );
}

function AddRange({ update }: { update: (fn: (p: URLSearchParams) => void) => void }) {
  const [open, setOpen] = useState(false);
  const [metric, setMetric] = useState("brightness");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const { byKey } = useMetrics();
  if (!open)
    return (
      <button type="button" className="btn small" onClick={() => setOpen(true)}>
        + Filter by measure
      </button>
    );
  const def = byKey[metric];
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        update((p) => {
          p.delete(`min_${metric}`);
          p.delete(`max_${metric}`);
          if (min.trim()) p.set(`min_${metric}`, min.trim());
          if (max.trim()) p.set(`max_${metric}`, max.trim());
        });
        setOpen(false);
        setMin("");
        setMax("");
      }}
    >
      <MetricSelect value={metric} onChange={setMetric} />
      <input className="input num" placeholder={def ? String(def.range[0]) : "min"} aria-label="Minimum" value={min} onChange={(e) => setMin(e.target.value)} />
      <span className="muted">to</span>
      <input className="input num" placeholder={def ? String(def.range[1]) : "max"} aria-label="Maximum" value={max} onChange={(e) => setMax(e.target.value)} />
      <button className="btn small primary" disabled={!min.trim() && !max.trim()}>
        Apply
      </button>
      <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

function Table({ films, q, update }: { films: FilmCard[]; q: LibraryQuery; update: (fn: (p: URLSearchParams) => void) => void }) {
  const sel = useSelection();
  const sortBy = (key: string) =>
    update((p) => {
      const same = (p.get("sort") ?? "title") === key;
      p.set("sort", key);
      p.set("order", same && p.get("order") !== "desc" ? "desc" : "asc");
    });
  const head = (key: string, label: React.ReactNode, num = false) => (
    <th className={num ? "num" : undefined} aria-sort={q.sort === key ? (q.order === "desc" ? "descending" : "ascending") : undefined}>
      <button type="button" onClick={() => sortBy(key)}>
        {label}
        {q.sort === key ? (q.order === "desc" ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  return (
    <table className="data">
      <thead>
        <tr>
          <th style={{ width: 28 }} />
          {head("title", "Title")}
          {head("year", "Year", true)}
          <th>Director</th>
          <th>Colors</th>
          <th>Tier</th>
          {TABLE_METRICS.map((m) => (
            <th className="num" key={m}>
              <button type="button" onClick={() => sortBy(m)}>
                <MetricTerm metric={m} short />
                {q.sort === m ? (q.order === "desc" ? " ↓" : " ↑") : ""}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {films.map((f) => (
          <tr key={f.id}>
            <td>
              <input type="checkbox" aria-label={`Select ${f.title}`} checked={sel.has(f.id)} onChange={() => sel.toggle(f.id)} />
            </td>
            <td style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }}>
              <Link to={`/films/${f.id}`}>{f.title}</Link>
            </td>
            <td className="num">{f.year ?? "–"}</td>
            <td className="muted" style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }}>
              {f.directors.join(", ")}
            </td>
            <td style={{ width: 140 }}>
              <Strip colors={f.strip} height={12} radius={3} />
            </td>
            <td>
              <TierBadge tier={f.tier} status={f.status} progress={f.progress} />
            </td>
            {TABLE_METRICS.map((m) => (
              <MetricCell key={m} metric={m} value={f.metrics[m]} />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MetricCell({ metric, value }: { metric: string; value: number | undefined }) {
  const { byKey } = useMetrics();
  return <td className="num">{value == null ? <span className="faint">–</span> : metricValue(byKey[metric], value)}</td>;
}

export function LibraryView() {
  const [params, setParams] = useSearchParams();
  const q = parseLibraryQuery(params);
  const [text, setText] = useState(q.q);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sel = useSelection();
  const { list: metrics, byKey } = useMetrics();
  const libraries = useApi<Library[]>("/libraries");
  const groups = useApi<GroupSummary[]>("/groups");
  const films = useApi<{ films: FilmCard[]; total: number }>(`/films?${filmsApiQuery(q)}`, { placeholderData: (prev) => prev });

  const update = (fn: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(params);
    fn(p);
    setParams(p, { replace: true });
  };

  useEffect(() => {
    const t = setTimeout(() => {
      if (text !== q.q) update((p) => (text ? p.set("q", text) : p.delete("q")));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  if (libraries.data && libraries.data.length === 0) {
    return (
      <div className="empty" style={{ marginTop: 40 }}>
        <h2>Point Chiaro at your films</h2>
        <p>Add a folder that contains movies. Chiaro finds the films, analyzes them in the background and never writes into the folder.</p>
        <AddLibrary />
      </div>
    );
  }

  const group = groups.data?.find((g) => String(g.id) === q.group);
  const list = films.data?.films ?? [];
  const setSort = (key: string) => update((p) => p.set("sort", key));
  const activeFilters = [q.status, q.flag].filter(Boolean).length + q.ranges.length;
  const folded = q.group ? list : foldShows(list, groups.data);
  const shows = folded.filter(isShow);
  const singles = folded.filter((x): x is FilmCard => !isShow(x));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Library</h1>
          <p className="sub">
            {films.data ? `${films.data.total} film${films.data.total === 1 ? "" : "s"}` : "Loading…"}
            {group && ` in ${group.name}`}
          </p>
        </div>
        <span className="spacer" />
        <AddFilmsButton className="btn" />
        <div className="seg" role="group" aria-label="Layout">
          <button type="button" className={q.view === "grid" ? "on" : ""} onClick={() => update((p) => p.delete("view"))}>
            Grid
          </button>
          <button type="button" className={q.view === "table" ? "on" : ""} onClick={() => update((p) => p.set("view", "table"))}>
            Table
          </button>
        </div>
        {list.length > 0 && (
          <ShareButton
            title="Share your library"
            cards={() => [
              {
                key: "library",
                label: "My library in numbers",
                file: (format) => `my-library-in-numbers-${format}.png`,
                draw: (canvas, o) => drawLibraryCard(canvas, libraryCounts(list), pickSuperlatives(list, byKey), o),
              },
            ]}
          />
        )}
      </div>

      <div className="toolbar">
        <input
          className="input"
          style={{ width: 260 }}
          type="search"
          placeholder="Search title, director, franchise…"
          aria-label="Search"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select className="select" aria-label="Sort by" value={q.sort} onChange={(e) => setSort(e.target.value)}>
          <option value="title">Title</option>
          <option value="year">Year</option>
          <option value="added">Recently added</option>
          <option value="analyzed">Recently analyzed</option>
          <optgroup label="Measure">
            {metrics.map((m) => (
              <option key={m.key} value={m.key}>
                {m.name}
              </option>
            ))}
          </optgroup>
        </select>
        <button
          type="button"
          className="btn"
          aria-label={q.order === "desc" ? "Descending" : "Ascending"}
          onClick={() => update((p) => p.set("order", q.order === "desc" ? "asc" : "desc"))}
        >
          {q.order === "desc" ? "↓ High first" : "↑ Low first"}
        </button>
        <button
          type="button"
          className={`btn${filtersOpen || activeFilters ? " on" : ""}`}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          Filters{activeFilters ? ` · ${activeFilters}` : ""} {filtersOpen ? "▴" : "▾"}
        </button>
        {group && (
          <span className="chip">
            {group.kind}: {group.name}
            <button type="button" aria-label="Remove group filter" onClick={() => update((p) => p.delete("group"))}>
              ×
            </button>
          </span>
        )}
        <RangeChips q={q} update={update} />
      </div>

      {filtersOpen && (
        <div className="filters-panel">
        <select className="select" aria-label="Status" value={q.status} onChange={(e) => update((p) => (e.target.value ? p.set("status", e.target.value) : p.delete("status")))}>
          <option value="">Any status</option>
          <option value="analyzed">Analyzed</option>
          <option value="deep">Deep analysis</option>
          <option value="survey">Survey only</option>
          <option value="pending">Waiting</option>
          <option value="failed">Failed</option>
          <option value="offline">Offline</option>
        </select>
        <select className="select" aria-label="Flag" value={q.flag} onChange={(e) => update((p) => (e.target.value ? p.set("flag", e.target.value) : p.delete("flag")))}>
          <option value="">Any picture</option>
          {Object.entries(FLAG_TEXT).map(([k, v]) => (
            <option key={k} value={k} title={v}>
              {k.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        <AddRange update={update} />
        </div>
      )}
      {films.error && <p className="error">{films.error.message}</p>}
      {films.isLoading && (
        <div className="cards">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="skeleton" style={{ aspectRatio: "4 / 3.4" }} />
          ))}
        </div>
      )}
      {films.data && list.length === 0 && (
        <div className="empty">
          <h2>No films match</h2>
          <p>Try removing a filter{films.data.total === 0 && libraries.data?.length ? ", or wait for the first scan to finish" : ""}.</p>
        </div>
      )}
      {list.length > 0 && q.view === "grid" && shows.length > 0 && singles.length > 0 && (
        <div className="section-head">
          <h2>Films</h2>
          <span className="faint small">{singles.length}</span>
        </div>
      )}
      {singles.length > 0 && q.view === "grid" && (
        <div className="cards">
          {singles.map((f) => (
            <FilmCardView key={f.id} film={f} selecting={sel.ids.length > 0} />
          ))}
        </div>
      )}
      {shows.length > 0 && q.view === "grid" && (
        <>
          <div className="section-head">
            <h2>Series</h2>
            <span className="faint small">
              {shows.length} show{shows.length === 1 ? "" : "s"} · open one to see its episodes side by side
            </span>
          </div>
          <div className="cards">
            {shows.map((s) => (
              <ShowCard key={s.name} show={s} />
            ))}
          </div>
        </>
      )}
      {list.length > 0 && q.view === "table" && <Table films={list} q={q} update={update} />}
      {list.length > 0 && q.view === "grid" && q.sort in Object.fromEntries(metrics.map((m) => [m.key, 1])) && (
        <p className="faint small" style={{ marginTop: 16 }}>
          Sorted by <MetricTerm metric={q.sort} />. Films without this measure are listed last.
        </p>
      )}
      <PaletteLegendHint films={list} />
    </>
  );
}

/** One quiet line explaining the strip under each card, the first time films appear. */
function PaletteLegendHint({ films }: { films: FilmCard[] }) {
  const first = films.find((f) => f.palette.length > 0);
  if (!first) return null;
  return (
    <p className="faint small row" style={{ marginTop: 18 }}>
      <PaletteDots palette={first.palette} max={4} />
      The band under each frame is the film's dominant color across its whole runtime, beginning to end.
    </p>
  );
}
