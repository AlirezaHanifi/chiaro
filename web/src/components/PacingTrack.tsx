import { useMemo, useState } from "react";
import type { Sprite } from "../api";
import { clock } from "../lib/format";
import { cutRate, median } from "../lib/pacing";
import { SpriteFrame } from "./SpriteFrame";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

/**
 * Cuts a minute along the runtime (cuts smoothed over about 90 s), with a dashed line at the film's
 * median rate. Same x scale as the color timeline; hover is shared with it.
 */
export function PacingTrack({
  cuts,
  duration,
  creditsStart,
  sprite,
  hover,
  onHover,
  height = 72,
}: {
  cuts: number[];
  duration: number;
  creditsStart?: number | null;
  sprite?: Sprite | null;
  hover: number | null;
  onHover: (f: number | null) => void;
  height?: number;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const end = creditsStart && creditsStart > 0 && creditsStart < duration ? creditsStart : duration;
  const points = 240;
  const rate = useMemo(() => cutRate(cuts, end, points), [cuts, end]);
  const med = useMemo(() => median(rate), [rate]);
  const top = Math.max(1, Math.ceil(Math.max(...rate, med * 1.2, 1) / 5) * 5);
  const pad = 3;
  const yOf = (v: number) => pad + (1 - v / top) * (height - pad * 2);
  const xOf = (i: number) => (((i + 0.5) / points) * end * width) / duration;
  const line = rate.map((v, i) => `${i ? "L" : "M"}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join("");
  const x0 = xOf(0);
  const x1 = xOf(points - 1);
  const area = `${line}L${x1.toFixed(1)},${height}L${x0.toFixed(1)},${height}Z`;

  return (
    <div className="chart" ref={wrap}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Cuts a minute across the runtime, median ${med.toFixed(1)}`}
        style={{ cursor: "crosshair" }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const f = Math.min(0.9999, Math.max(0, (e.clientX - r.left) / r.width));
          onHover(f);
          const t = f * duration;
          const i = Math.min(points - 1, Math.max(0, Math.floor((t / end) * points)));
          const v = t <= end ? (rate[i] ?? 0) : null;
          setTip({
            x: e.clientX,
            y: e.clientY,
            content: (
              <div className="stack" style={{ gap: 6 }}>
                {sprite && <SpriteFrame sprite={sprite} t={t} width={220} />}
                <div className="tt-row">
                  <strong>{clock(t)}</strong>
                  <span className="muted">{v == null ? "credits" : `${v.toFixed(1)} cuts a minute`}</span>
                </div>
                {v != null && v >= 0.2 && <div className="muted">Shots here last about {Math.round(60 / v)} s</div>}
              </div>
            ),
          });
        }}
        onMouseLeave={() => {
          onHover(null);
          setTip(null);
        }}
      >
        <rect x={0} y={0} width={width} height={height} rx={6} fill="var(--surface-2)" />
        <path d={area} fill="var(--series-1)" opacity={0.22} />
        <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={1.6} strokeLinejoin="round" />
        <line x1={0} x2={width} y1={yOf(med)} y2={yOf(med)} stroke="var(--ink-2)" strokeWidth={1} strokeDasharray="4 4" />
        <text x={width - 4} y={Math.max(11, yOf(med) - 4)} textAnchor="end">
          median {med.toFixed(1)} a minute
        </text>
        <text x={5} y={11}>
          {top}
        </text>
      </svg>
      {hover != null && !tip && <div aria-hidden className="xhair" style={{ left: `${hover * 100}%` }} />}
      <Tooltip tip={tip} />
    </div>
  );
}
