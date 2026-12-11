import { type ReactNode, useState } from "react";
import { type MetricValue, useMetrics } from "../api";
import { metricValue, unitLabel } from "../lib/format";
import { extent, linear, niceDomain, ticks } from "../lib/scale";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

export interface DotRangeRow {
  key: string | number;
  label: ReactNode;
  value: MetricValue | null;
  caveat?: string | null;
  /** A section heading row ("Season 2") instead of a film: no value, drawn as a small label. */
  heading?: string;
}

/**
 * Films on one shared scale for one measurement: the bar is the P10–P90 spread of moments, the dot
 * the median moment, the tick the film value. Rows keep their own labels, so no color is needed.
 */
export function DotRange({ metric, rows, labelWidth = 180 }: { metric: string; rows: DotRangeRow[]; labelWidth?: number }) {
  const { byKey } = useMetrics();
  const def = byKey[metric];
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const rowH = 26;
  const m = { l: labelWidth, r: 16, t: 4, b: 22 };
  const w = Math.max(40, width - m.l - m.r);
  const ext = extent(rows.flatMap((r) => (r.value ? [r.value.p10 ?? r.value.value, r.value.p90 ?? r.value.value, r.value.value] : []))) ?? [0, 1];
  const dom = niceDomain(def?.signed ? Math.min(ext[0], 0) : Math.min(0, ext[0]), Math.max(ext[1], def?.signed ? 0 : ext[1]), 5);
  const x = linear(dom, [0, w]);
  const h = rows.length * rowH;
  return (
    <div className="chart" ref={wrap}>
      <svg width={width} height={h + m.t + m.b} role="img" aria-label={`${def?.name ?? metric} by film`}>
        <g transform={`translate(${m.l},${m.t})`}>
          <g className="grid">
            {ticks(dom[0], dom[1], 5).map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={0} y2={h} />
                <text x={x(t)} y={h + 15} textAnchor="middle">
                  {metricValue(def, t).replace(/\.0(%?)$/, "$1")}
                </text>
              </g>
            ))}
          </g>
          {def?.signed && <line className="baseline" x1={x(0)} x2={x(0)} y1={0} y2={h} />}
          {rows.map((r, i) => {
            const cy = i * rowH + rowH / 2;
            const v = r.value;
            if (r.heading != null)
              return (
                <text key={r.key} x={-m.l} y={cy} dy="0.32em" style={{ fill: "var(--ink-2)", fontWeight: 600, fontSize: 11 }}>
                  {r.heading}
                </text>
              );
            return (
              <g
                key={r.key}
                onMouseMove={(e) =>
                  setTip({
                    x: e.clientX,
                    y: e.clientY,
                    content: (
                      <>
                        <div className="tt-title">{r.label}</div>
                        {v ? (
                          <>
                            <div className="tt-row">
                              <span className="muted">Film value</span>
                              <span>
                                {metricValue(def, v.value)} {unitLabel(def)}
                              </span>
                            </div>
                            {v.p50 != null && (
                              <div className="tt-row">
                                <span className="muted">Median moment</span>
                                <span>{metricValue(def, v.p50)}</span>
                              </div>
                            )}
                            {v.p10 != null && v.p90 != null && (
                              <div className="tt-row">
                                <span className="muted">P10–P90 of moments</span>
                                <span>
                                  {metricValue(def, v.p10)} to {metricValue(def, v.p90)}
                                </span>
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="muted">Not measured{def?.tier === "deep" ? " (needs deep analysis)" : ""}</div>
                        )}
                        {r.caveat && <div style={{ color: "var(--warning)", marginTop: 4 }}>⚠ {r.caveat}</div>}
                      </>
                    ),
                  })
                }
                onMouseLeave={() => setTip(null)}
              >
                <rect x={-m.l} y={i * rowH} width={width} height={rowH} fill="transparent" />
                <foreignObject x={-m.l} y={i * rowH} width={m.l - 10} height={rowH}>
                  <div
                    style={{
                      height: rowH,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 12,
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {r.caveat && <span style={{ color: "var(--warning)" }} aria-label={r.caveat}>⚠</span>}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{r.label}</span>
                  </div>
                </foreignObject>
                {v && v.p10 != null && v.p90 != null && (
                  <rect x={x(v.p10)} y={cy - 2} width={Math.max(2, x(v.p90) - x(v.p10))} height={4} rx={2} fill="var(--series-1)" opacity={0.35} />
                )}
                {v && v.p50 != null && <circle cx={x(v.p50)} cy={cy} r={4.5} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />}
                {v && <line x1={x(v.value)} x2={x(v.value)} y1={cy - 7} y2={cy + 7} stroke="var(--ink)" strokeWidth={2} strokeLinecap="round" />}
                {!v && (
                  <text x={4} y={cy} dy="0.32em" className="faint">
                    not measured
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="legend" style={{ marginLeft: m.l, marginTop: 2 }}>
        <span className="key">
          <svg width="16" height="10" aria-hidden>
            <line x1="8" x2="8" y1="0" y2="10" stroke="var(--ink)" strokeWidth="2" />
          </svg>
          film value
        </span>
        <span className="key">
          <svg width="12" height="10" aria-hidden>
            <circle cx="6" cy="5" r="4" fill="var(--series-1)" />
          </svg>
          median moment
        </span>
        <span className="key">
          <span className="sw" style={{ background: "var(--series-1)", opacity: 0.35, height: 4, width: 16 }} />
          P10–P90 of moments
        </span>
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}
