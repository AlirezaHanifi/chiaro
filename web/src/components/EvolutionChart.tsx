import { useState } from "react";
import { useNavigate } from "react-router";
import type { Evolution, MetricDef } from "../api";
import { assignSlots, SCATTER_SLOTS, seriesVar } from "../lib/color";
import { axisLabels, fullEpisodeLabel, multiSeason, seasonRuns } from "../lib/episodes";
import { episodeOf, metricValue, signed, unitLabel } from "../lib/format";
import { extent, linear, niceDomain, ticks } from "../lib/scale";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

type EvoFilm = Evolution["films"][number];

export function directorOf(f: EvoFilm): string | null {
  return f.directors[0] ?? null;
}

const truncate = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/**
 * Films in order on X; one measurement on Y with each film's P10–P90 spread; dots colored by
 * director. For a whole show (20 to 60 episodes across seasons) the labels thin out, a faint divider
 * and "Season N" mark each season, and dots stay one color per director (seasons are told apart by
 * the dividers). `highlightSeason` softly shades one season's span.
 */
export function EvolutionChart({
  evo,
  metric,
  def,
  highlightSeason = null,
}: {
  evo: Evolution;
  metric: string;
  def: MetricDef | undefined;
  highlightSeason?: number | null;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const navigate = useNavigate();
  const films = evo.films;
  const slots = assignSlots(films.map(directorOf), SCATTER_SLOTS);
  const color = (f: EvoFilm) => {
    const d = directorOf(f);
    const s = d != null ? slots.get(d) : undefined;
    return s == null ? "var(--other)" : seriesVar(s);
  };
  const multi = multiSeason(films);
  const runs = seasonRuns(films);
  const m = { l: 48, r: 16, t: multi ? 26 : 16, b: 42 };
  const height = 300;
  const w = Math.max(50, width - m.l - m.r);
  const h = height - m.t - m.b;
  const vals = films.flatMap((f) => {
    const v = f.metrics_full[metric];
    return v ? [v.value, v.p10 ?? v.value, v.p90 ?? v.value] : [];
  });
  const ext = extent(vals) ?? [0, 1];
  const lo = def?.signed ? Math.min(0, ext[0]) : ext[0] - (ext[1] - ext[0]) * 0.15;
  // Never pad past the measure's own range (brightness cannot go below 0).
  const dom = niceDomain(def ? Math.max(def.range[0], lo) : lo, ext[1], 4);
  const step = w / Math.max(1, films.length);
  const x = (i: number) => step * (i + 0.5);
  const y = linear(dom, [h, 0]);
  const dense = step < 22;
  const pts = films.map((f, i) => ({ f, i, v: f.metrics_full[metric] })).filter((p) => p.v);
  const shifts = evo.shifts.filter((s) => s.metric === metric);
  const idx = new Map(films.map((f, i) => [f.id, i]));
  const legend = [...slots.entries()];
  const others = films.some((f) => {
    const d = directorOf(f);
    return d == null || !slots.has(d);
  });
  const labels = axisLabels(films, w, 34);
  const named = !multi; // film or episode names under the labels, only when there is room

  return (
    <div className="chart" ref={wrap}>
      <svg width={width} height={height} role="img" aria-label={`${def?.name ?? metric} across the ${films.length} ${films.some((f) => episodeOf(f.title)) ? "episodes" : "films"} in order`}>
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
          {multi &&
            runs.map((r, k) => {
              const x0 = step * r.start;
              const runW = step * (r.end - r.start + 1);
              const focus = highlightSeason != null && r.season === highlightSeason;
              return (
                <g key={r.start} pointerEvents="none">
                  {focus && <rect x={x0} y={0} width={runW} height={h} fill="var(--ink)" opacity={0.06} />}
                  {k > 0 && <line x1={x0} x2={x0} y1={-18} y2={h} stroke="var(--border-strong)" strokeWidth={1} strokeDasharray="2 3" />}
                  <text x={x0 + 5} y={-8} style={{ fill: focus ? "var(--ink)" : "var(--ink-2)", fontSize: 11, fontWeight: focus ? 700 : 500 }}>
                    {runW >= 70 ? `Season ${r.season ?? "?"}` : `S${r.season ?? "?"}`}
                  </text>
                </g>
              );
            })}
          {shifts.map((s) => {
            const a = idx.get(s.from_id);
            const b = idx.get(s.to_id);
            if (a == null || b == null) return null;
            return <rect key={`${s.from_id}-${s.to_id}`} x={x(a)} y={0} width={x(b) - x(a)} height={h} fill="var(--shade)" />;
          })}
          <path
            d={pts.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v!.value)}`).join("")}
            fill="none"
            stroke="var(--ink-3)"
            strokeWidth={dense ? 1.5 : 2}
            strokeLinejoin="round"
          />
          {shifts.map((s) => {
            const a = idx.get(s.from_id);
            const b = idx.get(s.to_id);
            if (a == null || b == null) return null;
            const mid = (x(a) + x(b)) / 2;
            const top = Math.min(y(s.from_value), y(s.to_value));
            return (
              <text key={`t${s.from_id}`} x={mid} y={Math.max(10, top - 14)} textAnchor="middle" style={{ fill: "var(--ink)", fontWeight: 600 }}>
                {signed(s.delta, 1)}
              </text>
            );
          })}
          {pts.map(({ f, i, v }) => (
            <g
              key={f.id}
              style={{ cursor: "pointer" }}
              onClick={() => navigate(`/films/${f.id}`)}
              onMouseMove={(e) =>
                setTip({
                  x: e.clientX,
                  y: e.clientY,
                  content: (
                    <>
                      <div className="tt-title">
                        {episodeOf(f.title) ? `${fullEpisodeLabel(f)}` : f.title} {f.year ? `(${f.year})` : ""}
                      </div>
                      {f.directors.length > 0 && <div className="muted">dir. {f.directors.join(", ")}</div>}
                      <div className="tt-row" style={{ marginTop: 4 }}>
                        <span className="muted">{def?.name}</span>
                        <span>
                          {metricValue(def, v!.value)} {unitLabel(def)}
                        </span>
                      </div>
                      {v!.p10 != null && v!.p90 != null && (
                        <div className="tt-row">
                          <span className="muted">P10–P90 of moments</span>
                          <span>
                            {metricValue(def, v!.p10)} to {metricValue(def, v!.p90)}
                          </span>
                        </div>
                      )}
                      {evo.typical.values[metric] && (
                        <div className="tt-row">
                          <span className="muted">vs. group mean</span>
                          <span>{signed(v!.value - evo.typical.values[metric]!.mean, 1)}</span>
                        </div>
                      )}
                    </>
                  ),
                })
              }
              onMouseLeave={() => setTip(null)}
            >
              <rect x={x(i) - step / 2} y={0} width={step} height={h} fill="transparent" />
              {v!.p10 != null && v!.p90 != null && (
                <line x1={x(i)} x2={x(i)} y1={y(v!.p10)} y2={y(v!.p90)} stroke={color(f)} strokeWidth={dense ? 3 : 4} strokeLinecap="round" opacity={0.35} />
              )}
              <circle cx={x(i)} cy={y(v!.value)} r={dense ? 4 : 6} fill={color(f)} stroke="var(--surface-1)" strokeWidth={dense ? 1.5 : 2} />
            </g>
          ))}
          {labels.map((l) => {
            const f = films[l.index]!;
            return (
              <g key={f.id}>
                <text x={x(l.index)} y={h + 16} textAnchor="middle" style={l.major ? { fill: "var(--ink)", fontWeight: 700 } : undefined}>
                  {l.text}
                </text>
                {named && (!episodeOf(f.title) || (f.episode_title && step >= 70)) && (
                  <text x={x(l.index)} y={h + 30} textAnchor="middle" className="faint" style={{ fontSize: 10 }}>
                    {truncate(f.episode_title ?? f.title, step >= 110 ? 18 : 12)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      {(legend.length > 1 || (legend.length === 1 && others)) && (
        <div className="legend" style={{ marginLeft: m.l }}>
          {legend.map(([name, slot]) => (
            <span className="key" key={name}>
              <span className="sw" style={{ background: seriesVar(slot), borderRadius: "50%" }} />
              {name}
            </span>
          ))}
          {others && (
            <span className="key">
              <span className="sw" style={{ background: "var(--other)", borderRadius: "50%" }} />
              other / unknown director
            </span>
          )}
        </div>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}
