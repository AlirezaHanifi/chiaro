import { useMemo, useState } from "react";
import { type MetricDef, type Sprite, useMetrics } from "../api";
import { SCATTER_SLOTS, seriesVar } from "../lib/color";
import { clock, metricValue, pct, unitLabel } from "../lib/format";
import { type Grouping, type LinesMode, planOverlay, toggleHighlight } from "../lib/overlay";
import { extent, linear, niceDomain, ticks } from "../lib/scale";
import { sampleAt, smoothSeries } from "../lib/smooth";
import { spriteStyle } from "./SpriteFrame";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

export interface OverlayFilm {
  id: number;
  label: string;
  /** Title only, for the chips: "S01E03" for an episode. Defaults to `label`. */
  short?: string;
  /** The plain title (the plan groups by it). */
  title: string;
  values: (number | null)[];
  duration: number;
  credits?: { start: number; end: number } | null;
  sprite?: Sprite | null;
}

/**
 * Several films on one chart. X is the share of runtime (0 to 100%), Y one axis in the metric's
 * units. Up to three films get the categorical colors. With more, every film is a thin neutral line
 * and the median of all is dashed; click a film's chip (or its line) to highlight it, at most three
 * at a time. The highlighted ids live in the page's URL (`highlighted`, `onHighlight`).
 *
 * In "group" mode (by season, or by show) each group has its own median in its categorical color
 * (groups beyond the third share "other") and the films stay thin lines tinted in their group's color.
 * `planOverlay` decides every color; the share card uses the same function.
 */
export function OverlayChart({
  metric,
  films,
  height = 280,
  hover,
  onHover,
  domain,
  mode = "film",
  grouping = null,
  highlighted = [],
  onHighlight,
}: {
  metric: string;
  films: OverlayFilm[];
  height?: number;
  hover?: number | null;
  onHover?: (frac: number | null) => void;
  domain?: [number, number];
  mode?: LinesMode;
  grouping?: Grouping | null;
  highlighted?: number[];
  onHighlight?: (update: number[] | ((now: number[]) => number[])) => void;
}) {
  const { byKey } = useMetrics();
  const def: MetricDef | undefined = byKey[metric];
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [near, setNear] = useState<number | null>(null);

  const smooth = useMemo(() => films.map((f) => smoothSeries(f.values)), [films]);
  const plan = useMemo(() => planOverlay(films, { mode, grouping, highlighted }), [films, mode, grouping, highlighted]);
  const grouped = plan.mode === "group";
  const crowded = plan.crowded;
  const median = plan.median;

  const m = { l: 44, r: 12, t: 10, b: 24 };
  const w = Math.max(10, width - m.l - m.r);
  const h = height - m.t - m.b;
  const ext = extent(films.flatMap((f) => f.values)) ?? [0, 1];
  const dom = domain ?? niceDomain(def?.signed ? Math.min(ext[0], 0) : Math.min(ext[0], ext[0] * 0.9), ext[1]);
  const x = linear([0, 1], [0, w]);
  const y = linear(dom, [h, 0]);

  // A film under the pointer borrows the next free slot while it is pointed at (never saved, never on the card).
  const slotAt = (i: number): number | null => {
    const own = plan.slot[i] ?? null;
    const f = films[i] as OverlayFilm;
    if (own != null || !crowded || near !== f.id || plan.highlighted.length >= SCATTER_SLOTS) return own;
    return plan.highlighted.length;
  };
  const slotOf = (id: number) => slotAt(films.findIndex((f) => f.id === id));
  const toggle = (id: number) => onHighlight?.((now) => toggleHighlight(now, id));
  const neutral = "var(--ink-3)";
  const slotColor = (slot: number | null | undefined, fallback = neutral) => (slot == null ? fallback : seriesVar(slot));
  const anyColored = films.some((_, i) => slotAt(i) != null);

  const path = (vals: (number | null)[]) => {
    let d = "";
    let pen = false;
    vals.forEach((v, i) => {
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x((i + 0.5) / vals.length).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const frac = hover ?? null;
  const yTicks = ticks(dom[0], dom[1], 4);
  const stroke = (id: number) => {
    const i = films.findIndex((f) => f.id === id);
    return grouped ? slotColor(plan.tint[i], "var(--other)") : slotColor(slotAt(i));
  };
  const order = [...films].sort((a, b) => Number(slotOf(a.id) != null) - Number(slotOf(b.id) != null));
  const credits = films.find((f) => f.credits)?.credits;

  const nearest = (f: number, py: number): number | null => {
    let best: number | null = null;
    let bd = Infinity;
    films.forEach((film, i) => {
      const v = sampleAt(smooth[i] as (number | null)[], f);
      if (v == null) return;
      const d = Math.abs(y(v) - py);
      if (d < bd) {
        bd = d;
        best = film.id;
      }
    });
    return best;
  };

  const tipFor = (f: number, cx: number, cy: number, focusId: number | null): TipState => {
    const rows = films
      .map((film, i) => ({ film, v: sampleAt(smooth[i] as (number | null)[], f) }))
      .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity));
    // Group mode: the group medians, then the line under the pointer. Film mode: every film (the first dozen when crowded).
    const shown = grouped ? rows.filter(({ film }) => film.id === focusId) : crowded && rows.length > 14 ? rows.filter(({ film }) => film.id === focusId || plan.highlighted.includes(film.id)).concat(rows.filter(({ film }) => film.id !== focusId && !plan.highlighted.includes(film.id)).slice(0, 6)) : rows;
    const frames = rows.filter(({ film }) => film.sprite && (crowded ? film.id === focusId || plan.highlighted.includes(film.id) : grouped ? film.id === focusId : true)).slice(0, SCATTER_SLOTS);
    return {
      x: cx,
      y: cy,
      content: (
        <>
          <div className="tt-title">{pct(f)} of the runtime</div>
          {grouped &&
            plan.groups.map((g) => {
              const v = sampleAt(g.median, f);
              return (
                <div className="tt-row" key={g.key}>
                  <span className="muted">
                    <span className="swatch" style={{ background: slotColor(g.slot, "var(--other)") }} /> {g.label} median
                  </span>
                  <span>{v == null ? "excluded" : `${metricValue(def, v)} ${unitLabel(def)}`}</span>
                </div>
              );
            })}
          {shown.map(({ film, v }) => (
            <div className="tt-row" key={film.id} style={film.id === focusId ? { fontWeight: 600 } : undefined}>
              <span className="muted">
                <span className="swatch" style={{ background: stroke(film.id) }} /> {film.label}
                {film.duration ? ` · ${clock(f * film.duration)}` : ""}
              </span>
              <span>{v == null ? "excluded" : `${metricValue(def, v)} ${unitLabel(def)}`}</span>
            </div>
          ))}
          {!grouped && shown.length < rows.length && <div className="faint small">and {rows.length - shown.length} more</div>}
          {frames.length > 0 && (
            <div className="row" style={{ gap: 4, marginTop: 6 }}>
              {frames.map(({ film }) => {
                const sp = film.sprite as Sprite;
                return (
                  <div
                    key={film.id}
                    title={film.label}
                    style={{ width: 84, aspectRatio: `${sp.tile_w} / ${sp.tile_h}`, borderRadius: 3, ...spriteStyle(sp, f * film.duration) }}
                  />
                );
              })}
            </div>
          )}
        </>
      ),
    };
  };

  const compact = films.length > 12;
  const chip = (f: OverlayFilm) => {
    const i = films.indexOf(f);
    const slot = grouped ? plan.tint[i] : slotAt(i);
    const on = grouped ? true : slot != null;
    const clickable = crowded && !grouped;
    return (
      <button
        type="button"
        key={f.id}
        className="chip legend-chip"
        style={compact ? { fontSize: 11, padding: "0 6px", height: 22 } : undefined}
        aria-pressed={clickable ? plan.highlighted.includes(f.id) : undefined}
        disabled={!clickable}
        onClick={() => toggle(f.id)}
        onMouseEnter={() => setNear(f.id)}
        onMouseLeave={() => setNear(null)}
        title={clickable ? `${f.label}: ${plan.highlighted.includes(f.id) ? "click to stop highlighting" : "click to highlight"}` : f.label}
      >
        <span className="swatch" style={{ background: grouped ? slotColor(slot, "var(--other)") : slotColor(slot), opacity: on ? 1 : 0.6 }} />
        {f.short ?? f.label}
      </button>
    );
  };

  return (
    <div>
      {grouped ? (
        <div style={{ marginBottom: 6, display: "grid", gap: 4 }}>
          {plan.groups.map((g) => (
            <div className="legend" key={g.key} style={{ alignItems: "center", gap: 4 }}>
              <span className="key" style={{ minWidth: 150, fontWeight: 600 }}>
                <span className="sw" style={{ background: slotColor(g.slot, "var(--other)"), height: 3, width: 16, borderRadius: 2 }} />
                {`${g.label} · ${g.count} episode${g.count === 1 ? "" : "s"}`}
              </span>
              {g.members.map((i) => chip(films[i] as OverlayFilm))}
            </div>
          ))}
          {plan.groups.some((g) => g.slot == null) && (
            <span className="faint small">Groups beyond the third share one neutral color; the tooltip names each one.</span>
          )}
        </div>
      ) : (
        <div className="legend" style={{ marginBottom: 6, gap: compact ? 4 : undefined }}>
          {films.map(chip)}
          {median && (
            <span className="chip faint-chip">
              <svg width="16" height="6" aria-hidden="true">
                <line x1="0" x2="16" y1="3" y2="3" stroke="var(--ink-2)" strokeWidth="1.5" strokeDasharray="4 3" />
              </svg>
              Median of all {films.length}
            </span>
          )}
        </div>
      )}
      <div className="chart" ref={wrap}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${def?.name ?? metric} across the runtime, ${films.length} films overlaid`}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const f = Math.min(0.9999, Math.max(0, (e.clientX - r.left - m.l) / w));
            const id = crowded || grouped ? nearest(f, e.clientY - r.top - m.t) : null;
            setNear(id);
            onHover?.(f);
            setTip(tipFor(f, e.clientX, e.clientY, id));
          }}
          onMouseLeave={() => {
            onHover?.(null);
            setNear(null);
            setTip(null);
          }}
          onClick={() => {
            if (crowded && near != null) toggle(near);
          }}
          style={crowded && near != null ? { cursor: "pointer" } : undefined}
        >
          <g transform={`translate(${m.l},${m.t})`}>
            {credits && (
              <g>
                <rect x={x(credits.start)} y={0} width={Math.max(0, x(credits.end) - x(credits.start))} height={h} fill="var(--shade)" />
                <text x={x(credits.start) + 4} y={11}>
                  credits
                </text>
              </g>
            )}
            <g className="grid">
              {yTicks.map((t) => (
                <g key={t}>
                  <line x1={0} x2={w} y1={y(t)} y2={y(t)} />
                  <text x={-8} y={y(t)} dy="0.32em" textAnchor="end">
                    {metricValue(def, t).replace(/\.0(%?)$/, "$1")}
                  </text>
                </g>
              ))}
            </g>
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <text key={f} x={x(f)} y={h + 16} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}>
                {Math.round(f * 100)}%
              </text>
            ))}
            {order.map((f) => {
              const i = films.indexOf(f);
              const slot = slotAt(i);
              const on = slot != null;
              const isNear = grouped && near === f.id;
              return (
                <g key={f.id} fill="none" strokeLinejoin="round" strokeLinecap="round">
                  {!grouped && (on || !crowded) && <path d={path(f.values)} stroke={stroke(f.id)} strokeWidth={1} opacity={0.2} />}
                  <path
                    d={path(smooth[i] as (number | null)[])}
                    stroke={stroke(f.id)}
                    strokeWidth={grouped ? (isNear ? 2 : 1) : on ? 2.5 : 1.25}
                    opacity={grouped ? (isNear ? 0.9 : 0.3) : on ? 1 : crowded && anyColored ? 0.4 : 0.55}
                  />
                </g>
              );
            })}
            {median && <path d={path(median)} fill="none" stroke="var(--ink)" strokeWidth={1.75} strokeDasharray="5 4" opacity={0.85} pointerEvents="none" />}
            {grouped &&
              [...plan.groups]
                .sort((a, b) => Number(a.slot != null) - Number(b.slot != null))
                .map((g) => (
                  <path key={g.key} d={path(g.median)} fill="none" stroke={slotColor(g.slot, "var(--other)")} strokeWidth={g.slot != null ? 3 : 2.25} strokeLinejoin="round" pointerEvents="none" />
                ))}
            {frac != null && (
              <g pointerEvents="none">
                <line className="crosshair" x1={x(frac)} x2={x(frac)} y1={0} y2={h} />
                {grouped
                  ? plan.groups.map((g) => {
                      const v = sampleAt(g.median, frac);
                      return v == null ? null : <circle key={g.key} cx={x(frac)} cy={y(v)} r={4} fill={slotColor(g.slot, "var(--other)")} stroke="var(--surface-1)" strokeWidth={2} />;
                    })
                  : films.map((f, i) => {
                      const v = sampleAt(smooth[i] as (number | null)[], frac);
                      if (v == null || (crowded && slotAt(i) == null)) return null;
                      return <circle key={f.id} cx={x(frac)} cy={y(v)} r={4} fill={stroke(f.id)} stroke="var(--surface-1)" strokeWidth={2} />;
                    })}
              </g>
            )}
          </g>
        </svg>
        <Tooltip tip={tip} />
      </div>
    </div>
  );
}
