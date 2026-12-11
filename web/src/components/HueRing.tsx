import { useState } from "react";
import { pct } from "../lib/format";
import { Tooltip, type TipState } from "./Tooltip";

// Same 12 sectors as the color vocabulary (30° each, starting at 10° OKLCh hue).
const SECTOR_NAMES = ["red", "orange", "amber", "yellow", "green", "teal", "cyan", "azure", "blue", "violet", "magenta", "rose"];

export function hueName(deg: number): string {
  const sector = Math.floor((((deg - 10) % 360) + 360) % 360 / 30);
  return SECTOR_NAMES[sector] ?? "red";
}

/**
 * Where the film's color sits on the hue circle (OKLCh hue, weighted by chroma so near-greys barely
 * count). Bars point outward from a ring drawn in the hue itself.
 */
export function HueRing({ hue, size = 220 }: { hue: number[]; size?: number }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const n = hue.length || 36;
  const max = Math.max(...hue, 1e-6);
  const c = size / 2;
  const r0 = size * 0.22;
  const r1 = size * 0.47;
  const step = 360 / n;
  const top = hue.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0])[0];
  const polar = (deg: number, r: number) => {
    const a = ((deg - 90) * Math.PI) / 180; // 0° at the top, clockwise
    return [c + r * Math.cos(a), c + r * Math.sin(a)] as const;
  };
  const wedge = (i: number, ra: number, rb: number) => {
    const a0 = i * step + 0.8;
    const a1 = (i + 1) * step - 0.8;
    const [x0, y0] = polar(a0, ra);
    const [x1, y1] = polar(a1, ra);
    const [x2, y2] = polar(a1, rb);
    const [x3, y3] = polar(a0, rb);
    return `M${x0},${y0}A${ra},${ra} 0 0 1 ${x1},${y1}L${x2},${y2}A${rb},${rb} 0 0 0 ${x3},${y3}Z`;
  };
  return (
    <div className="chart" style={{ width: size }}>
      <svg width={size} height={size} role="img" aria-label="Hue distribution">
        {hue.map((v, i) => {
          const mid = i * step + step / 2;
          const len = (v / max) * (r1 - r0 - 8);
          return (
            <g
              key={i}
              onMouseMove={(e) =>
                setTip({
                  x: e.clientX,
                  y: e.clientY,
                  content: (
                    <>
                      <div className="tt-title">
                        {hueName(mid)} <span className="muted">· {Math.round(i * step)}–{Math.round((i + 1) * step)}°</span>
                      </div>
                      <div>{pct(v, 1)} of the color</div>
                    </>
                  ),
                })
              }
              onMouseLeave={() => setTip(null)}
            >
              <path d={wedge(i, r0, r1)} fill="transparent" />
              <path d={wedge(i, r0, r0 + 5)} fill={`oklch(0.7 0.12 ${mid})`} />
              {len > 0.5 && <path d={wedge(i, r0 + 7, r0 + 7 + len)} fill={`oklch(0.7 0.12 ${mid})`} />}
            </g>
          );
        })}
        {top && top[0] > 0 && (
          <>
            <text x={c} y={c - 4} textAnchor="middle" style={{ fill: "var(--ink)", fontSize: 13, fontWeight: 600 }}>
              {hueName(top[1] * step + step / 2)}
            </text>
            <text x={c} y={c + 12} textAnchor="middle">
              leading hue
            </text>
          </>
        )}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}
