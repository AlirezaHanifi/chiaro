import { useEffect, useRef, useState } from "react";
import { type Series, type Sprite, useApi } from "../api";
import { clock, pct } from "../lib/format";
import { SpriteFrame } from "./SpriteFrame";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

interface Cell {
  index: number;
  name: string;
  hex: string;
}

/**
 * The film's colors across its runtime: each column is a slice of the film, its height split among
 * the colors on screen in that slice (lighter colors on top). Excluded slices (black, credits) are
 * dimmed. Pointing at a moment shows the time, the colors and the nearest frame.
 */
export function ColorTimeline({
  series,
  sprite,
  height = 72,
  hover,
  onHover,
  showTip = true,
}: {
  series: Series;
  sprite?: Sprite | null;
  height?: number;
  hover?: number | null; // runtime fraction from a linked chart
  onHover?: (frac: number | null) => void;
  showTip?: boolean;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const vocab = useApi<Cell[]>("/vocabulary", { staleTime: Infinity });

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const n = series.strip.length;
    const page = getComputedStyle(c).getPropertyValue("--page").trim() || "#0b0b0b";
    for (let i = 0; i < n; i++) {
      const x0 = Math.floor((i / n) * width);
      const x1 = Math.ceil(((i + 1) / n) * width);
      const cells = [...(series.strip[i] ?? [])].sort((a, b) => b[0] - a[0]);
      const total = cells.reduce((s, [, share]) => s + share, 0);
      let y = 0;
      for (const [cell, share] of cells) {
        const h = total > 0 ? (share / total) * height : 0;
        ctx.fillStyle = series.cells[String(cell)] ?? "#000";
        ctx.fillRect(x0, Math.floor(y), x1 - x0, Math.ceil(h) + 1);
        y += h;
      }
      if (total === 0) {
        ctx.fillStyle = page;
        ctx.fillRect(x0, 0, x1 - x0, height);
      }
      const ex = series.excluded[i] ?? 0;
      if (ex > 0.5) {
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = page;
        ctx.fillRect(x0, 0, x1 - x0, height);
        ctx.globalAlpha = 1;
      }
    }
  }, [series, width, height]);

  const names = new Map((vocab.data ?? []).map((c) => [c.index, c.name]));
  const pick = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.min(0.9999, Math.max(0, (clientX - r.left) / r.width));
  };

  const frac = hover ?? null;
  return (
    <div className="chart" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width: "100%", height, display: "block", borderRadius: 6, cursor: "crosshair" }}
        role="img"
        aria-label="Color timeline across the runtime"
        onMouseMove={(e) => {
          const f = pick(e.clientX, e.currentTarget);
          onHover?.(f);
          if (!showTip) return;
          const i = Math.floor(f * series.strip.length);
          const t = f * series.duration;
          const cells = [...(series.strip[i] ?? [])].sort((a, b) => b[1] - a[1]);
          const ex = series.excluded[i] ?? 0;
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
                {ex > 0.5 ? (
                  <div className="muted">Excluded from film values ({series.credits && f >= series.credits.start ? "credits" : "black frames"})</div>
                ) : (
                  cells.map(([cell, share]) => (
                    <div className="tt-row" key={cell}>
                      <span className="row" style={{ gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: series.cells[String(cell)] }} />
                        <span>{names.get(cell) ?? `cell ${cell}`}</span>
                      </span>
                      <span className="muted">{pct(share)}</span>
                    </div>
                  ))
                )}
              </div>
            ),
          });
        }}
        onMouseLeave={() => {
          onHover?.(null);
          setTip(null);
        }}
      />
      {frac != null && !tip && (
        <div
          aria-hidden
          style={{
            position: "absolute",
            top: -3,
            bottom: -3,
            left: `${frac * 100}%`,
            width: 2,
            marginLeft: -1,
            background: "var(--ink)",
            borderRadius: 1,
            pointerEvents: "none",
          }}
        />
      )}
      <Tooltip tip={tip} />
    </div>
  );
}
