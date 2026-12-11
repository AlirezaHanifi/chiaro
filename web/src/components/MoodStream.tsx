import { useMemo, useState } from "react";
import type { Mood, Sprite } from "../api";
import { clock, pct } from "../lib/format";
import { characteristicHex } from "../lib/moodColor";
import { SpriteFrame } from "./SpriteFrame";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

export function moodColor(m: Mood): string {
  return characteristicHex(m.palette);
}

/**
 * Where each recurring mood holds the screen, stacked across the runtime. Same width and x scale as
 * the color timeline; `hover` and `onHover` are runtime fractions shared with it.
 */
export function MoodStream({
  moods,
  duration,
  sprite,
  hover,
  onHover,
  height = 44,
}: {
  moods: Mood[];
  duration: number;
  sprite?: Sprite | null;
  hover: number | null;
  onHover: (f: number | null) => void;
  height?: number;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const bins = moods[0]?.series.length ?? 0;

  const paths = useMemo(() => {
    if (!bins) return [];
    const below = new Array<number>(bins).fill(0);
    return moods.map((m) => {
      const lo = below.slice();
      const hi = lo.map((v, b) => v + (m.series[b] ?? 0));
      below.splice(0, bins, ...hi);
      const x = (b: number) => (b / bins) * width;
      const y = (v: number) => (1 - v) * height;
      let d = "";
      for (let b = 0; b < bins; b++) d += `${b ? "L" : "M"}${x(b).toFixed(1)},${y(hi[b] as number).toFixed(1)}L${x(b + 1).toFixed(1)},${y(hi[b] as number).toFixed(1)}`;
      for (let b = bins - 1; b >= 0; b--) d += `L${x(b + 1).toFixed(1)},${y(lo[b] as number).toFixed(1)}L${x(b).toFixed(1)},${y(lo[b] as number).toFixed(1)}`;
      return d + "Z";
    });
  }, [moods, bins, width, height]);

  if (!bins) return null;
  return (
    <div className="chart" ref={wrap}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Recurring color moods across the runtime"
        style={{ cursor: "crosshair", borderRadius: 6, background: "var(--surface-2)" }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const f = Math.min(0.9999, Math.max(0, (e.clientX - r.left) / r.width));
          onHover(f);
          const b = Math.floor(f * bins);
          const t = f * duration;
          const rows = moods
            .map((m) => ({ m, v: m.series[b] ?? 0 }))
            .filter((r2) => r2.v > 0.01)
            .sort((p, q) => q.v - p.v);
          setTip({
            x: e.clientX,
            y: e.clientY,
            content: (
              <div className="stack" style={{ gap: 6 }}>
                {sprite && <SpriteFrame sprite={sprite} t={t} width={220} />}
                <div className="tt-row">
                  <strong>{clock(t)}</strong>
                  <span className="muted">{pct(f)} through</span>
                </div>
                {rows.length === 0 ? (
                  <div className="muted">Excluded from film values</div>
                ) : (
                  rows.map(({ m, v }) => (
                    <div className="tt-row" key={m.name}>
                      <span className="row" style={{ gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: moodColor(m) }} />
                        <span>{m.name}</span>
                      </span>
                      <span className="muted">{pct(v)}</span>
                    </div>
                  ))
                )}
              </div>
            ),
          });
        }}
        onMouseLeave={() => {
          onHover(null);
          setTip(null);
        }}
      >
        {paths.map((d, i) => (
          <path key={moods[i]?.name ?? i} d={d} fill={moodColor(moods[i] as Mood)} stroke="var(--page)" strokeWidth={0.5} />
        ))}
      </svg>
      {hover != null && !tip && <div aria-hidden className="xhair" style={{ left: `${hover * 100}%` }} />}
      <Tooltip tip={tip} />
    </div>
  );
}
