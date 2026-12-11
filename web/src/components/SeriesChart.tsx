import { useState } from "react";
import { type MetricDef, useMetrics } from "../api";
import { clock, metricValue, pct, unitLabel } from "../lib/format";
import { extent, linear, niceDomain, ticks } from "../lib/scale";
import { smoothSeries } from "../lib/smooth";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

/**
 * One measurement across a film's runtime. X is the share of runtime (so films of any length line
 * up); a single Y axis in the metric's own units. Credits are shaded and labelled. The strong line is
 * a rolling mean (about 2.5% of the runtime); the raw per-bin values sit faintly behind it.
 * `reference` draws a faint dashed line (for example the median of the compared films).
 */
export function SeriesChart({
  metric,
  values,
  duration,
  credits,
  height = 180,
  hover,
  onHover,
  domain,
  compact = false,
  reference,
}: {
  metric: string;
  values: (number | null)[];
  duration: number;
  credits?: { start: number; end: number } | null;
  height?: number;
  hover?: number | null;
  onHover?: (frac: number | null) => void;
  domain?: [number, number];
  compact?: boolean;
  reference?: (number | null)[];
}) {
  const { byKey } = useMetrics();
  const def: MetricDef | undefined = byKey[metric];
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const m = compact ? { l: 4, r: 4, t: 4, b: 4 } : { l: 44, r: 12, t: 10, b: 24 };
  const w = Math.max(10, width - m.l - m.r);
  const h = height - m.t - m.b;
  const ext = extent(values) ?? [0, 1];
  const dom = domain ?? niceDomain(def?.signed ? Math.min(ext[0], 0) : Math.min(ext[0], ext[0] * 0.9), ext[1]);
  const x = linear([0, 1], [0, w]);
  const y = linear(dom, [h, 0]);
  const n = values.length;
  const xAt = (i: number) => x((i + 0.5) / n);

  // Lines with gaps where values are missing (fully excluded bins).
  const base = y(Math.max(dom[0], Math.min(dom[1], def?.signed ? 0 : dom[0])));
  const build = (vals: (number | null)[], dx = xAt) => {
    let line = "";
    let fill = "";
    let run: [number, number][] = [];
    const pts = (r: [number, number][]) => r.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join("L");
    const flush = () => {
      if (run.length === 0) return;
      line += `M${pts(run)}`;
      fill += `M${(run[0] as [number, number])[0].toFixed(1)},${base}L${pts(run)}L${(run[run.length - 1] as [number, number])[0].toFixed(1)},${base}Z`;
      run = [];
    };
    vals.forEach((v, i) => {
      if (v == null) flush();
      else run.push([dx(i), y(v)]);
    });
    flush();
    return { line, fill };
  };
  const smooth = smoothSeries(values);
  const raw = build(values);
  const sm = build(smooth);
  const ref = reference ? build(reference, (i) => x((i + 0.5) / reference.length)) : null;

  const yTicks = ticks(dom[0], dom[1], compact ? 2 : 4);
  const frac = hover ?? null;
  const hi = frac == null ? -1 : Math.min(n - 1, Math.floor(frac * n));
  const hv = hi >= 0 ? smooth[hi] ?? null : null;

  return (
    <div className="chart" ref={wrap}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`${def?.name ?? metric} across the runtime`}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const f = Math.min(0.9999, Math.max(0, (e.clientX - r.left - m.l) / w));
          onHover?.(f);
          const i = Math.floor(f * n);
          const v = values[i];
          const sv = smooth[i];
          setTip({
            x: e.clientX,
            y: e.clientY,
            content: (
              <>
                <div className="tt-title">
                  {clock(f * duration)} <span className="muted">· {pct(f)}</span>
                </div>
                <div className="tt-row">
                  <span className="muted">{def?.name ?? metric}</span>
                  <span>{v == null ? "excluded" : `${metricValue(def, v)} ${unitLabel(def)}`}</span>
                </div>
                {v != null && sv != null && (
                  <div className="tt-row">
                    <span className="muted">Smoothed</span>
                    <span>{metricValue(def, sv)}</span>
                  </div>
                )}
              </>
            ),
          });
        }}
        onMouseLeave={() => {
          onHover?.(null);
          setTip(null);
        }}
      >
        <g transform={`translate(${m.l},${m.t})`}>
          {credits && (
            <g>
              <rect x={x(credits.start)} y={0} width={Math.max(0, x(credits.end) - x(credits.start))} height={h} fill="var(--shade)" />
              {!compact && (
                <text x={x(credits.start) + 4} y={11}>
                  credits
                </text>
              )}
            </g>
          )}
          {!compact && (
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
          )}
          {!compact &&
            [0, 0.25, 0.5, 0.75, 1].map((f) => (
              <text key={f} x={x(f)} y={h + 16} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}>
                {duration ? clock(f * duration) : pct(f)}
              </text>
            ))}
          {ref && <path d={ref.line} fill="none" stroke="var(--ink-3)" strokeWidth={1.25} strokeDasharray="4 3" opacity={0.8} />}
          <path d={sm.fill} fill="var(--series-1)" opacity={compact ? 0.2 : 0.12} />
          <path d={raw.line} fill="none" stroke="var(--series-1)" strokeWidth={1} opacity={0.3} strokeLinejoin="round" />
          <path d={sm.line} fill="none" stroke="var(--series-1)" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
          {hi >= 0 && (
            <g pointerEvents="none">
              <line className="crosshair" x1={xAt(hi)} x2={xAt(hi)} y1={0} y2={h} />
              {hv != null && <circle cx={xAt(hi)} cy={y(hv)} r={4} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />}
            </g>
          )}
        </g>
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}
