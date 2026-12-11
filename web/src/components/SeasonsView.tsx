import { useState } from "react";
import { Link } from "react-router";
import type { Evolution, MetricDef, Season } from "../api";
import { COMPARE_MAX, capIds, compareHref } from "../lib/episodes";
import { metricValue, unitLabel } from "../lib/format";
import { EvolutionChart } from "./EvolutionChart";
import { extent, linear, niceDomain, ticks } from "../lib/scale";
import { MetricSelect, MetricTerm } from "./MetricTerm";
import { PanelShare } from "./PaletteShare";
import type { ShareCardDef } from "./ShareDialog";
import { PaletteBar } from "./Palette";
import { Strip } from "./Strip";
import { Tooltip, TipRow, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

/** Seasons on X, the median of one measure per season as a dot. */
function SeasonChart({ seasons, metric, def, groupId }: { seasons: Season[]; metric: string; def: MetricDef | undefined; groupId: number }) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const m = { l: 48, r: 16, t: 16, b: 30 };
  const height = 240;
  const w = Math.max(50, width - m.l - m.r);
  const h = height - m.t - m.b;
  const pts = seasons.flatMap((s, i) => (s.metrics[metric] != null ? [{ s, i, v: s.metrics[metric]! }] : []));
  const ext = extent(pts.map((p) => p.v)) ?? [0, 1];
  const lo = def?.signed ? Math.min(0, ext[0]) : ext[0] - (ext[1] - ext[0]) * 0.15;
  const dom = niceDomain(def ? Math.max(def.range[0], lo) : lo, ext[1], 4);
  const step = w / Math.max(1, seasons.length);
  const x = (i: number) => step * (i + 0.5);
  const y = linear(dom, [h, 0]);
  return (
    <div className="chart" ref={wrap}>
      <svg width={width} height={height} role="img" aria-label={`${def?.name ?? metric} for each season`}>
        <g transform={`translate(${m.l},${m.t})`}>
          <g className="grid">
            {ticks(dom[0], dom[1], 4).map((t) => (
              <g key={t}>
                <line x1={0} x2={w} y1={y(t)} y2={y(t)} />
                <text x={-8} y={y(t)} dy="0.32em" textAnchor="end">
                  {metricValue(def, t).replace(/\.0(%?)$/, "$1")}
                </text>
              </g>
            ))}
          </g>
          <path d={pts.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join("")} fill="none" stroke="var(--ink-3)" strokeWidth={2} strokeLinejoin="round" />
          {pts.map(({ s, i, v }) => (
            <g
              key={s.season}
              onMouseMove={(e) =>
                setTip({
                  x: e.clientX,
                  y: e.clientY,
                  content: (
                    <>
                      <div className="tt-title">Season {s.season}</div>
                      <TipRow label={`Median ${def?.name.toLowerCase() ?? metric}`} value={`${metricValue(def, v)} ${unitLabel(def)}`} />
                      <TipRow label="Episodes measured" value={`${s.analyzed} of ${s.count}`} />
                    </>
                  ),
                })
              }
              onMouseLeave={() => setTip(null)}
            >
              <rect x={x(i) - step / 2} y={0} width={step} height={h} fill="transparent" />
              <circle cx={x(i)} cy={y(v)} r={6} fill="var(--series-1, var(--accent))" stroke="var(--surface-1)" strokeWidth={2} />
            </g>
          ))}
          {seasons.map((s, i) => (
            <Link key={s.season} to={`/groups/${groupId}?season=${s.season}`}>
              <text x={x(i)} y={h + 18} textAnchor="middle">
                S{s.season}
              </text>
            </Link>
          ))}
        </g>
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}

function span(years: Season["years"]): string {
  if (years.length !== 2) return "";
  return years[0] === years[1] ? String(years[0]) : `${years[0]}–${years[1]}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "seasons 1 and 2", "seasons 1, 2 and 4". */
function seasonList(nums: number[]): string {
  const head = nums.slice(0, -1).join(", ");
  return `season${nums.length === 1 ? "" : "s"} ${head ? `${head} and ` : ""}${nums[nums.length - 1]}`;
}

/** Level 1 of a series page: the season-to-season chart, the whole show episode by episode, then one row per season. */
export function SeasonsView({
  groupId,
  seasons,
  metric,
  setMetric,
  def,
  cards,
  ready,
  episodes,
}: {
  groupId: number;
  seasons: Season[];
  metric: string;
  setMetric: (m: string) => void;
  def: MetricDef | undefined;
  /** The page's share cards, for the Share button on the season chart. */
  cards: () => ShareCardDef[];
  /** Ids of the analyzed episodes: only those can be compared. */
  ready: Set<number>;
  /** Every episode of the show (undefined while loading). */
  episodes?: Evolution;
}) {
  const [ticked, setTicked] = useState<number[]>([]);
  const idsOf = (s: Season) => s.film_ids.filter((id) => ready.has(id));
  const allIds = seasons.flatMap(idsOf);
  const picked = seasons.filter((s) => ticked.includes(s.season));
  const pickedIds = picked.flatMap(idsOf);
  const toggle = (n: number) => setTicked((cur) => (cur.includes(n) ? cur.filter((v) => v !== n) : [...cur, n]));
  const note = (total: number) => (total > COMPARE_MAX ? `Compare takes up to ${COMPARE_MAX} episodes: the first ${COMPARE_MAX} of ${total} are used.` : null);
  return (
    <>
      <section className="panel section">
        <header>
          <h2>
            How the <MetricTerm metric={metric} /> changes from season to season
          </h2>
          <span className="spacer" />
          <MetricSelect value={metric} onChange={setMetric} />
          {seasons.length > 1 && <PanelShare title="Share this series" cards={cards} initial="seasons" />}
        </header>
        {seasons.filter((s) => s.metrics[metric] != null).length < 2 ? (
          <p className="muted">Two analyzed seasons are needed to compare them.</p>
        ) : (
          <SeasonChart seasons={seasons} metric={metric} def={def} groupId={groupId} />
        )}
        <p className="faint small" style={{ marginTop: 6 }}>
          Each dot is the median over the season's analyzed episodes.
        </p>
      </section>

      <section className="panel section">
        <header>
          <h2>
            How the <MetricTerm metric={metric} /> changes from episode to episode
          </h2>
          <span className="spacer" />
          {episodes && episodes.films.length >= 2 && <PanelShare title="Share this series" cards={cards} initial="members" />}
        </header>
        {!episodes ? (
          <div className="skeleton" style={{ height: 300 }} />
        ) : episodes.films.length < 2 ? (
          <p className="muted">Two analyzed episodes are needed to see change over time.</p>
        ) : (
          <EvolutionChart evo={episodes} metric={metric} def={def} />
        )}
        <p className="faint small" style={{ marginTop: 6 }}>
          Every episode of the show, season after season. Dividers mark the seasons, shaded gaps the biggest shifts. Click a dot to open the episode.
        </p>
      </section>

      <section className="section">
        <div className="row" style={{ alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <h2>Seasons</h2>
          <span className="spacer" />
          {picked.length >= 2 && (
            <Link className="btn primary" to={compareHref(pickedIds)} title={note(pickedIds.length) ?? undefined}>
              Compare {seasonList(picked.map((s) => s.season))}
            </Link>
          )}
          {allIds.length >= 2 && (
            <Link className="btn" to={compareHref(allIds)} title={note(allIds.length) ?? undefined}>
              Compare all episodes
            </Link>
          )}
        </div>
        {(note(allIds.length) || (picked.length >= 2 && note(pickedIds.length))) && (
          <p className="faint small" style={{ marginTop: 4 }}>
            {picked.length >= 2 && note(pickedIds.length) ? note(pickedIds.length) : note(allIds.length)}
          </p>
        )}
        {seasons.length > 1 && <p className="faint small" style={{ marginTop: 4 }}>Tick two or more seasons to compare them together.</p>}
        <div className="season-rows" style={{ marginTop: 8 }}>
          {seasons.map((s) => {
            const ids = idsOf(s);
            return (
              <div key={s.season} style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", gap: 8, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={ticked.includes(s.season)}
                  onChange={() => toggle(s.season)}
                  aria-label={`Select season ${s.season} to compare`}
                  disabled={ids.length === 0}
                />
                <Link to={`/groups/${groupId}?season=${s.season}`} className="season-row" aria-label={`Season ${s.season}`}>
                  <div className="head">
                    <h3>Season {s.season}</h3>
                    <span className="muted small">
                      {plural(s.count, "episode")}
                      {s.analyzed < s.count ? ` · ${s.analyzed} analyzed` : ""}
                      {span(s.years) ? ` · ${span(s.years)}` : ""}
                    </span>
                  </div>
                  <div className="bands" aria-label="Dominant color of each episode, beginning to end">
                    {s.strips.map((st, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: strips are positional
                      <Strip key={i} colors={st} height={8} radius={2} />
                    ))}
                    {s.strips.length === 0 && <span className="faint small">waiting for analysis</span>}
                  </div>
                  <PaletteBar palette={s.palette} height={14} />
                </Link>
                {ids.length >= 2 ? (
                  <Link className="btn small" to={compareHref(capIds(ids).ids)} aria-label={`Compare the episodes of season ${s.season}`}>
                    Compare
                  </Link>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
