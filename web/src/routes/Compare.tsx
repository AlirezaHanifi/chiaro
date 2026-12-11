import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type Compare, type CompareFilm, type MetricDef, useApi, useMetrics } from "../api";
import { type ShareCardDef, ShareButton, slug } from "../components/ShareDialog";
import { drawRuntimeCard, drawSharedScaleCard } from "../lib/chartCards";
import { drawCompareCard } from "../lib/shareCards";
import { ColorTimeline } from "../components/ColorTimeline";
import { DotRange } from "../components/DotRange";
import { EpisodeTitle } from "../components/EpisodeTitle";
import { FilmPicker } from "../components/FilmPicker";
import { OverlayChart } from "../components/OverlayChart";
import { MetricSelect, MetricTerm } from "../components/MetricTerm";
import { PaletteBar } from "../components/Palette";
import { SeriesChart } from "../components/SeriesChart";
import { spriteStyle } from "../components/SpriteFrame";
import { Tooltip, type TipState } from "../components/Tooltip";
import { COMPARE_MAX, mergeIds } from "../lib/episodes";
import { CAVEAT_FLAGS, episodeLabel, episodeOf, FLAG_TEXT, filmLabel, signed } from "../lib/format";
import { groupingOf, groupLegend, groupOf, type Grouping, highlightIds, type LinesMode, planOverlay } from "../lib/overlay";
import { parseIds } from "../lib/filters";
import { extent, niceDomain } from "../lib/scale";
import { medianSeries, smoothSeries } from "../lib/smooth";
import { useSelection } from "../selection";

const FRAME_POINTS = [0.08, 0.24, 0.4, 0.56, 0.72, 0.88];
const DOT_METRICS = ["brightness", "contrast", "colorfulness", "saturation", "warmth", "shadows", "teal_orange", "cut_rate"];

function caveat(f: CompareFilm): string | null {
  const flags = f.flags.filter((x) => CAVEAT_FLAGS.has(x));
  return flags.length ? flags.map((x) => FLAG_TEXT[x]).join("; ") : null;
}

function Label({ f, onRemove }: { f: CompareFilm; onRemove?: () => void }) {
  const c = caveat(f);
  return (
    <div className="cmp-label">
      <div className="row" style={{ gap: 6, minWidth: 0 }}>
        {c && (
          <span title={`Not directly comparable: ${c}`} style={{ color: "var(--warning)" }} aria-label="Not directly comparable">
            ⚠
          </span>
        )}
        <Link to={`/films/${f.id}`} title={f.title} style={{ minWidth: 0 }}>
          <EpisodeTitle title={f.title} />
        </Link>
        {onRemove && (
          <button type="button" className="btn ghost small" aria-label={`Remove ${f.title}`} onClick={onRemove} style={{ marginLeft: "auto" }}>
            ×
          </button>
        )}
      </div>
      <span className="faint small">{[f.year, f.directors.join(", ")].filter(Boolean).join(" · ")}</span>
    </div>
  );
}

/** The short name of a title where there are many of them: "S01E03" for an episode (the show's
 * name too when the titles come from several shows), else the title. */
function shortName(f: { title: string; year: number | null }, grouping: Grouping | null): string {
  const e = episodeOf(f.title);
  if (!e) return filmLabel(f);
  return grouping === "show" ? f.title : e.code;
}

/** With more titles than this the matrix drops the numbers: color only, the tooltip has the value. */
const MATRIX_NUMBERS_MAX = 12;

function SimilarityMatrix({ data, grouping }: { data: Compare; grouping: Grouping | null }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const { byKey } = useMetrics();
  const films = data.films;
  const dense = films.length > MATRIX_NUMBERS_MAX;
  const pairOf = useMemo(() => {
    const m = new Map<string, Compare["pairs"][number]>();
    for (const p of data.pairs) m.set(p.a < p.b ? `${p.a}-${p.b}` : `${p.b}-${p.a}`, p);
    return m;
  }, [data.pairs]);
  const cell = dense ? { width: 18, minWidth: 0, height: 18, padding: 0 } : {};
  const name = (f: (typeof films)[number], i: number) => (dense ? shortName(f, grouping) : `${i + 1}. ${f.title}`);
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="matrix" aria-label="Pairwise similarity">
        <thead>
          <tr>
            <th />
            {films.map((f, i) => (
              <th
                key={f.id}
                title={f.title}
                style={{ textAlign: "center", ...(dense ? { writingMode: "vertical-rl", padding: "2px 0", fontSize: 10, maxWidth: "none", width: 18 } : {}) }}
              >
                {dense ? shortName(f, grouping) : i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {films.map((a, i) => (
            <tr key={a.id}>
              <th title={a.title} style={dense ? { fontSize: 10, padding: "0 6px" } : undefined}>
                {name(a, i)}
              </th>
              {films.map((b, j) => {
                const s = data.similarity[i]?.[j] ?? 0;
                const pair = pairOf.get(a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`);
                return (
                  <td
                    key={b.id}
                    className="tabular"
                    style={{
                      ...cell,
                      background: i === j ? "var(--surface-2)" : `color-mix(in srgb, var(--seq-2) ${Math.round(s * 0.85)}%, var(--surface-2))`,
                      color: i === j ? "var(--ink-3)" : "var(--ink)",
                    }}
                    onMouseMove={(e) =>
                      i !== j &&
                      setTip({
                        x: e.clientX,
                        y: e.clientY,
                        content: (
                          <>
                            <div className="tt-title">
                              {a.title} × {b.title}
                            </div>
                            <div>Similarity {Math.round(s)} / 100</div>
                            {pair && pair.differences.length > 0 && (
                              <div className="muted" style={{ marginTop: 4 }}>
                                Differs most in{" "}
                                {pair.differences
                                  .slice(0, 3)
                                  .map((d) => `${byKey[d.metric]?.name.toLowerCase() ?? d.metric} (${signed(pair.a === a.id ? d.delta : -d.delta, 1)})`)
                                  .join(", ")}
                              </div>
                            )}
                          </>
                        ),
                      })
                    }
                    onMouseLeave={() => setTip(null)}
                  >
                    {dense ? null : i === j ? "–" : Math.round(s)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="faint small" style={{ marginTop: 8 }}>
        100 means the same look. Based on each film's palette over the shared 200-color vocabulary, its tonal and color measures, and its brightness arc.
      </p>
      <Tooltip tip={tip} />
    </div>
  );
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv(data: Compare) {
  const keys = Object.keys(data.films[0]?.metrics_full ?? {});
  const rows = [["id", "title", "year", "tier", ...keys.flatMap((k) => [k, `${k}_p10`, `${k}_p90`])].join(",")];
  for (const f of data.films) {
    const cells = keys.flatMap((k) => {
      const v = f.metrics_full[k];
      return [v?.value ?? "", v?.p10 ?? "", v?.p90 ?? ""];
    });
    rows.push([f.id, `"${f.title.replace(/"/g, '""')}"`, f.year ?? "", f.tier ?? "", ...cells].join(","));
  }
  download("chiaro-comparison.csv", rows.join("\n"), "text/csv");
}

export function CompareView() {
  const [params, setParams] = useSearchParams();
  const ids = parseIds(params.get("ids")).slice(0, COMPARE_MAX);
  const hlParam = params.get("hl");
  const sel = useSelection();
  const { byKey } = useMetrics();
  const data = useApi<Compare>(ids.length >= 2 ? `/compare?ids=${ids.join(",")}&bins=120` : null, { placeholderData: (p) => p });
  const [hover, setHover] = useState<number | null>(null);
  const [curve, setCurve] = useState("brightness");
  const [note, setNote] = useState<string | null>(null);
  const hl = useMemo(() => highlightIds(parseIds(hlParam), ids), [hlParam, ids.join(",")]);
  /** Change one or more URL params at once (null removes one); everything else stays. Reads the
   * live URL, not this render's copy, so two quick clicks don't overwrite each other. */
  const patch = (changes: Record<string, string | null> | ((now: URLSearchParams) => Record<string, string | null>)) =>
    setParams(
      () => {
        const n = new URLSearchParams(window.location.search);
        if (typeof changes === "function") changes = changes(new URLSearchParams(n));
        for (const [k, v] of Object.entries(changes)) {
          if (v == null || v === "") n.delete(k);
          else n.set(k, v);
        }
        return n;
      },
      { replace: true },
    );
  const setIds = (next: number[]) => {
    const kept = highlightIds(parseIds(hlParam), next);
    patch(next.length ? { ids: next.join(","), hl: kept.length ? kept.join(",") : null } : { ids: null, hl: null, view: null, lines: null });
  };
  const addMany = (more: number[]) => {
    const { ids: merged, dropped } = mergeIds(ids, more);
    setNote(dropped > 0 ? `Compare takes up to ${COMPARE_MAX} titles: ${dropped} episode${dropped === 1 ? " was" : "s were"} left out.` : null);
    setIds(merged);
  };
  const setView = (v: "overlay" | "rows") => patch({ view: v });
  /** Takes the new list, or a function of the highlighted ids as they are in the URL right now. */
  const setHl = (next: number[] | ((now: number[]) => number[])) =>
    patch((now) => {
      const list =
        typeof next === "function" ? next(highlightIds(parseIds(now.get("hl")), parseIds(now.get("ids")).slice(0, COMPARE_MAX))) : next;
      return { hl: list.length ? list.join(",") : null };
    });

  // Episodes of several seasons (or shows) default to one median line per season (show).
  const grouping = groupingOf(data.data?.films ?? []);
  const mode: LinesMode = grouping && params.get("lines") !== "film" ? "group" : "film";
  const overlay: OverlayState = { mode, grouping, hl };
  const overlayFilms = useMemo(
    () =>
      (data.data?.films ?? []).map((f) => ({
        id: f.id,
        title: f.title,
        label: filmLabel(f),
        short: shortName(f, grouping),
        values: f.series.metrics[curve] ?? [],
        duration: f.duration ?? 0,
        credits: f.series.credits,
        sprite: f.sprite,
      })),
    [data.data, curve, grouping],
  );

  const head = (
    <div className="page-head">
      <div>
        <h1>Compare</h1>
        <p className="sub">Films side by side, aligned on the share of runtime so the same point in each story lines up.</p>
      </div>
      <span className="spacer" />
      {ids.length < COMPARE_MAX && <FilmPicker exclude={ids} onPick={(f) => setIds([...ids, f.id])} onPickMany={addMany} placeholder="Add a film, show or season…" />}
      {data.data && (
        <>
          <ShareButton title="Share this comparison" cards={() => compareCards(data.data as Compare, byKey, curve, overlay)} />
          <button type="button" className="btn ghost" onClick={() => download("chiaro-comparison.json", JSON.stringify(data.data, null, 2), "application/json")}>
            JSON
          </button>
          <button type="button" className="btn ghost" onClick={() => exportCsv(data.data as Compare)}>
            CSV
          </button>
        </>
      )}
    </div>
  );
  const noteLine = note ? (
    <p className="small" role="status" style={{ marginBottom: 12, color: "var(--warning)" }}>
      {note}
    </p>
  ) : null;

  if (ids.length < 2) {
    return (
      <>
        {head}
        {noteLine}
        <div className="empty">
          <h2>Pick two to {COMPARE_MAX} titles</h2>
          <p>Select films in the library (the box on each frame) and press Compare, or add them here one by one. Search a show to add a whole season or all of its episodes.</p>
          {sel.ids.length >= 2 && (
            <button type="button" className="btn primary" style={{ marginTop: 14 }} onClick={() => setIds(sel.ids.slice(0, COMPARE_MAX))}>
              Compare the {Math.min(COMPARE_MAX, sel.ids.length)} selected films
            </button>
          )}
          {ids.length === 1 && <p style={{ marginTop: 10 }}>One film chosen so far.</p>}
        </div>
      </>
    );
  }
  if (data.error) return <>{head}<p className="error">{data.error.message}</p></>;
  if (!data.data) return <>{head}<div className="skeleton" style={{ height: 400 }} /></>;

  const films = data.data.films;
  const remove = (id: number) => setIds(ids.filter((x) => x !== id));
  const curveExt = extent(films.flatMap((f) => f.series.metrics[curve] ?? []));
  const curveDomain = curveExt ? niceDomain(curveExt[0], curveExt[1], 3) : undefined;
  const viewParam = params.get("view");
  const view: "overlay" | "rows" = viewParam === "rows" || viewParam === "overlay" ? viewParam : films.length <= 3 ? "overlay" : "rows";
  const curveMedian = medianSeries(films.map((f) => smoothSeries(f.series.metrics[curve] ?? [])), 120);
  const pairs = [...data.data.pairs].sort((a, b) => b.similarity - a.similarity);
  const title = (id: number) => films.find((f) => f.id === id)?.title ?? "";

  const label = (f: CompareFilm) => (grouping ? (episodeOf(f.title) ? (grouping === "show" ? f.title : (episodeLabel(f) ?? f.title)) : filmLabel(f)) : filmLabel(f));
  // Rows grouped by season (show) with a small heading between groups; the order inside a group is kept.
  const groupedRows = <T extends { id: number; title: string }>(items: T[]): { heading?: string; item?: T }[] => {
    if (!grouping) return items.map((item) => ({ item }));
    const keys: string[] = [];
    const buckets = new Map<string, { label: string; items: T[] }>();
    for (const item of items) {
      const g = groupOf(item.title, grouping);
      if (!buckets.has(g.key)) {
        buckets.set(g.key, { label: g.label, items: [] });
        keys.push(g.key);
      }
      buckets.get(g.key)!.items.push(item);
    }
    return keys.flatMap((k) => [{ heading: buckets.get(k)!.label }, ...buckets.get(k)!.items.map((item) => ({ item }))]);
  };

  const curveRow = (f: CompareFilm) => (
    <div className="cmp-row" key={f.id} style={{ padding: "4px 0" }}>
      <Label f={f} />
      <SeriesChart
        metric={curve}
        values={f.series.metrics[curve] ?? []}
        duration={f.duration ?? 0}
        credits={f.series.credits}
        height={films.length > 12 ? 56 : 72}
        compact
        domain={curveDomain}
        reference={curveMedian}
        hover={hover}
        onHover={setHover}
      />
    </div>
  );

  return (
    <>
      {head}
      {noteLine}
      {films.some((f) => caveat(f)) && (
        <p className="small" style={{ marginBottom: 12, color: "var(--warning)" }}>
          ⚠ marks films whose color measures are not directly comparable (black-and-white, HDR tone-mapped, or too few samples). Hover the mark for details.
        </p>
      )}

      <section className="panel">
        <header>
          <h2>Color across the runtime</h2>
          <span className="muted small">Point at any row to line up the same moment in every film.</span>
        </header>
        {films.map((f) => (
          <div className="cmp-row" key={f.id}>
            <Label f={f} onRemove={() => remove(f.id)} />
            <ColorTimeline series={f.series} sprite={f.sprite} height={40} hover={hover} onHover={setHover} />
          </div>
        ))}
        <div className="cmp-row" style={{ paddingTop: 2 }}>
          <span />
          <div className="row faint small tabular" style={{ justifyContent: "space-between" }}>
            <span>start</span>
            <span>25%</span>
            <span>50%</span>
            <span>75%</span>
            <span>end</span>
          </div>
        </div>
      </section>

      <section className="panel section">
        <header>
          <h2>Frames at the same point in the story</h2>
        </header>
        <div className="cmp-row" style={{ paddingTop: 0 }}>
          <span />
          <div className="frames-row faint small tabular" style={{ gridTemplateColumns: `repeat(${FRAME_POINTS.length}, 1fr)` }}>
            {FRAME_POINTS.map((p) => (
              <span key={p} style={{ textAlign: "center", aspectRatio: "auto", background: "none" }}>
                {Math.round(p * 100)}%
              </span>
            ))}
          </div>
        </div>
        {films.map((f) => (
          <div className="cmp-row" key={f.id}>
            <Label f={f} />
            <div className="frames-row" style={{ gridTemplateColumns: `repeat(${FRAME_POINTS.length}, 1fr)` }}>
              {FRAME_POINTS.map((p) => (
                <div key={p} style={f.sprite ? spriteStyle(f.sprite, p * (f.duration ?? 0)) : undefined} title={`${Math.round(p * 100)}% through`} />
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="panel section">
        <header>
          <h2>
            <MetricTerm metric={curve} /> over the runtime
          </h2>
          <span className="spacer" />
          <div className="seg" role="group" aria-label="Chart layout" style={{ margin: "0 8px" }}>
            <button type="button" className={view === "overlay" ? "on" : ""} aria-pressed={view === "overlay"} onClick={() => setView("overlay")}>
              Overlay
            </button>
            <button type="button" className={view === "rows" ? "on" : ""} aria-pressed={view === "rows"} onClick={() => setView("rows")}>
              Rows
            </button>
          </div>
          {view === "overlay" && grouping && (
            <div className="seg" role="group" aria-label="Lines" style={{ marginRight: 8 }}>
              <button type="button" className={mode === "film" ? "on" : ""} aria-pressed={mode === "film"} onClick={() => patch({ lines: "film" })}>
                Each film
              </button>
              <button type="button" className={mode === "group" ? "on" : ""} aria-pressed={mode === "group"} onClick={() => patch({ lines: null })}>
                By {grouping}
              </button>
            </div>
          )}
          <MetricSelect value={curve} onChange={setCurve} include={(k) => k in (films[0]?.series.metrics ?? {})} />
          <span style={{ marginLeft: 8 }}>
            <ShareButton title="Share this comparison" cards={() => compareCards(data.data as Compare, byKey, curve, overlay)} initial="runtime" />
          </span>
        </header>
        <p className="muted small" style={{ marginBottom: 8 }}>
          {view === "overlay"
            ? films.length <= 3
              ? "Each film is one line, drawn as a rolling average with the raw values faint behind it. Left to right is the share of each film's runtime, so the same point in the story lines up. Point at the chart to compare values."
              : mode === "group"
                ? `Each ${grouping} has its own median line in its color, over its episodes as thin tinted lines. Left to right is the share of each runtime.`
                : "Every film is a thin grey line and the dashed line is the median of all of them. Click a line, or a film above, to color it (up to three at once); the highlighted ones are kept in the link and on the share card. Left to right is the share of each film's runtime."
            : `Each film has its own row on one shared scale${curveDomain ? ` (${curveDomain[0]} to ${curveDomain[1]})` : ""}, so a higher line is a higher value in every film. The dashed line is the median of all films.`}{" "}
          Shaded areas are end credits.
        </p>
        {view === "overlay" ? (
          <OverlayChart
            metric={curve}
            mode={mode}
            grouping={grouping}
            highlighted={hl}
            onHighlight={setHl}
            films={overlayFilms}
            domain={curveDomain}
            hover={hover}
            onHover={setHover}
          />
        ) : (
          groupedRows(films).map((row) =>
            row.heading != null ? (
              <h3 key={`h-${row.heading}`} className="small muted" style={{ margin: "10px 0 2px" }}>
                {row.heading}
              </h3>
            ) : (
              curveRow(row.item!)
            ),
          )
        )}
      </section>

      <section className="section">
        <div className="row" style={{ alignItems: "baseline" }}>
          <h2>Measurements on a shared scale</h2>
          <span className="spacer" />
          <ShareButton title="Share this comparison" cards={() => compareCards(data.data as Compare, byKey, curve, overlay)} initial="shared" />
        </div>
        <div className="grid-2" style={{ marginTop: 12 }}>
          {DOT_METRICS.map((m) => (
            <div className="panel" key={m}>
              <h3 style={{ marginBottom: 8 }}>
                <MetricTerm metric={m} />
              </h3>
              <DotRange
                metric={m}
                labelWidth={170}
                rows={groupedRows(films).map((row) =>
                  row.heading != null
                    ? { key: `h-${row.heading}`, label: "", value: null, heading: row.heading }
                    : { key: row.item!.id, label: label(row.item!), value: row.item!.metrics_full[m] ?? null, caveat: caveat(row.item!) },
                )}
              />
            </div>
          ))}
        </div>
      </section>

      <div className="grid-2 section">
        <section className="panel">
          <h2>Palettes</h2>
          <div className="stack" style={{ gap: 10 }}>
            {films.map((f) => (
              <div key={f.id} className="stack" style={{ gap: 4 }}>
                <span className="small">{label(f)}</span>
                <PaletteBar palette={f.palette} height={22} />
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>How alike they look</h2>
          {pairs.length > 1 && (
            <p className="small" style={{ marginBottom: 12 }}>
              Closest pair: <strong>{title(pairs[0]!.a)}</strong> and <strong>{title(pairs[0]!.b)}</strong> ({Math.round(pairs[0]!.similarity)}). Furthest:{" "}
              <strong>{title(pairs[pairs.length - 1]!.a)}</strong> and <strong>{title(pairs[pairs.length - 1]!.b)}</strong> (
              {Math.round(pairs[pairs.length - 1]!.similarity)}).
            </p>
          )}
          <SimilarityMatrix data={data.data} grouping={grouping} />
        </section>
      </div>
    </>
  );
}

/** The comparison as a shareable card: the films' colors, plus the measures where the first two
 * differ most, in words. */
function compareCard(c: Compare, byKey: Record<string, MetricDef>): ShareCardDef {
  const films = c.films.slice(0, 4);
  const [a, b] = films;
  const pair = c.pairs.find((p) => (p.a === a?.id && p.b === b?.id) || (p.a === b?.id && p.b === a?.id));
  const lines: string[] = [];
  if (a && b && pair) {
    lines.push(`They look ${Math.round(pair.similarity)}/100 alike.`);
    for (const d of [...pair.differences].sort((x, y) => Math.abs(y.scaled) - Math.abs(x.scaled)).slice(0, 2)) {
      const va = a.metrics[d.metric];
      const vb = b.metrics[d.metric];
      if (va == null || vb == null || va === vb) continue;
      const name = (byKey[d.metric]?.name ?? d.metric.replace(/_/g, " ")).toLowerCase();
      const [hi, lo] = va > vb ? [a, b] : [b, a];
      const r = (v: number) => Math.round(v * 10) / 10;
      lines.push(`${hi.title} has more ${name} (${r(Math.max(va, vb))} vs ${r(Math.min(va, vb))} for ${lo.title}).`);
    }
  }
  return {
    key: "compare",
    label: "Comparison",
    frame: true,
    file: (format) => `${slug(films.map((f) => f.title).join(" vs "))}-${format}.png`,
    draw: (canvas, o) => drawCompareCard(canvas, films, lines, o),
  };
}

/** How the overlay chart is set: the lines mode and which films the owner highlighted. The share
 * card is drawn from the same state, so it matches what is on screen. */
export interface OverlayState {
  mode: LinesMode;
  grouping: Grouping | null;
  hl: number[];
}

/** A file-name base that stays short for a comparison of dozens of titles. */
function fileBase(c: Compare): string {
  const names = c.films.map((f) => f.title);
  return slug(names.length <= 4 ? names.join(" vs ") : `${names[0]} and ${names.length - 1} more`);
}

/** Every card the comparison can make: the colors, the chosen measure over the runtime (colored
 * exactly like the overlay chart), and the measures on a shared scale. */
export function compareCards(c: Compare, byKey: Record<string, MetricDef>, curve: string, overlay: OverlayState): ShareCardDef[] {
  const base = fileBase(c);
  const cards: ShareCardDef[] = [compareCard(c, byKey)];
  if (c.films.some((f) => (f.series.metrics[curve] ?? []).some((v) => v != null)))
    cards.push({
      key: "runtime",
      label: "Over the runtime",
      file: (format) => `${base}-${slug(curve)}-over-the-runtime-${format}.png`,
      draw: (canvas, o) => {
        const items = c.films.map((f) => ({ id: f.id, title: f.title, year: f.year, values: f.series.metrics[curve] ?? [] }));
        const plan = planOverlay(items, { mode: overlay.mode, grouping: overlay.grouping, highlighted: overlay.hl });
        const keys = plan.mode === "group" && overlay.grouping ? groupLegend(plan.groups, overlay.grouping) : [];
        return drawRuntimeCard(canvas, items, byKey[curve], curve, o, plan, keys);
      },
    });
  const defs = DOT_METRICS.map((k) => byKey[k]).filter((d): d is MetricDef => !!d && c.films.some((f) => f.metrics_full[d.key]));
  if (defs.length > 0)
    cards.push({
      key: "shared",
      label: "Shared scale",
      file: (format) => `${base}-measurements-${format}.png`,
      // The films highlighted in the overlay come first, so they take the same colors here.
      draw: (canvas, o) => {
        const first = overlay.hl.map((id) => c.films.find((f) => f.id === id)).filter((f): f is CompareFilm => !!f);
        return drawSharedScaleCard(canvas, [...first, ...c.films.filter((f) => !overlay.hl.includes(f.id))], defs, o);
      },
    });
  return cards;
}
