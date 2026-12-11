import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { characteristicHex } from "../lib/moodColor";
import { useNavigate } from "react-router";
import type { Atlas, AtlasPoint, MetricDef } from "../api";
import { assignSlots, SCATTER_SLOTS, seriesVar } from "../lib/color";
import { episodeOf } from "../lib/format";
import { clamp, linear } from "../lib/scale";
import { Tooltip, type TipState } from "./Tooltip";
import { useWidth } from "./useWidth";

export type ColorBy = "film" | "decade" | "director" | "franchise";

/** Words for the two ends of an axis, per metric: [lower end, higher end]. */
const ENDS: Record<string, [string, string]> = {
  brightness: ["darker", "brighter"],
  contrast: ["flatter", "more contrast"],
  dynamic_range: ["narrower range", "wider range"],
  shadows: ["fewer deep shadows", "more deep shadows"],
  highlights: ["fewer highlights", "more highlights"],
  colorfulness: ["more muted", "more colorful"],
  saturation: ["less saturated", "more saturated"],
  warmth: ["cooler", "warmer"],
  tint: ["greener", "more magenta"],
  teal_orange: ["less teal and orange", "more teal and orange"],
};

/** What each end of one map axis means, in words; null when no measure explains it well. */
export function axisEnds(hints: Atlas["axes"]["x"] | undefined, byKey: Record<string, MetricDef>): { lo: string; hi: string } | null {
  const strong = (hints ?? []).filter((h) => Math.abs(h.r) >= 0.4).slice(0, 2);
  if (!strong.length) return null;
  const say = (high: boolean) =>
    strong
      .map((h) => {
        const pair = ENDS[h.metric] ?? [`less ${byKey[h.metric]?.name.toLowerCase() ?? h.metric}`, `more ${byKey[h.metric]?.name.toLowerCase() ?? h.metric}`];
        return (h.r > 0) === high ? pair[1] : pair[0];
      })
      .join(", ");
  return { lo: say(false), hi: say(true) };
}

export function pointHref(p: AtlasPoint): string {
  return p.kind === "series" && p.group_id != null ? `/groups/${p.group_id}` : `/films/${p.id}`;
}

function decadeOf(p: AtlasPoint): number | null {
  return p.year ? Math.floor(p.year / 10) * 10 : null;
}

type Box = [number, number, number, number]; // x, y, w, h

const overlaps = (a: Box, b: Box, pad = 0) => a[0] < b[0] + b[2] + pad && b[0] < a[0] + a[2] + pad && a[1] < b[1] + b[3] + pad && b[1] < a[1] + a[3] + pad;

/** Does the circle touch the box? */
function circleHits(cx: number, cy: number, r: number, b: Box): boolean {
  const nx = clamp(cx, b[0], b[0] + b[2]);
  const ny = clamp(cy, b[1], b[1] + b[3]);
  return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
}

interface Placed {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

const LABEL_H = 13;
const labelWidth = (t: string) => t.length * 6.3 + 4;

/** Candidate spots around a dot, nearest first: right, left, above, below, then the diagonals. */
function candidates(cx: number, cy: number, r: number, w: number): (Box & { anchor: Placed["anchor"] })[] {
  const g = 3;
  const h = LABEL_H;
  const d = r * 0.75;
  return [
    Object.assign([cx + r + g, cy - h / 2, w, h] as Box, { anchor: "start" as const }),
    Object.assign([cx - r - g - w, cy - h / 2, w, h] as Box, { anchor: "end" as const }),
    Object.assign([cx - w / 2, cy - r - g - h, w, h] as Box, { anchor: "middle" as const }),
    Object.assign([cx - w / 2, cy + r + g, w, h] as Box, { anchor: "middle" as const }),
    Object.assign([cx + d + 1, cy - d - h, w, h] as Box, { anchor: "start" as const }),
    Object.assign([cx - d - 1 - w, cy - d - h, w, h] as Box, { anchor: "end" as const }),
    Object.assign([cx + d + 1, cy + d, w, h] as Box, { anchor: "start" as const }),
    Object.assign([cx - d - 1 - w, cy + d, w, h] as Box, { anchor: "end" as const }),
  ];
}

function PaletteBar({ p }: { p: AtlasPoint }) {
  const total = p.palette.reduce((s, c) => s + c.share, 0) || 1;
  return (
    <div style={{ display: "flex", height: 8, borderRadius: 3, overflow: "hidden", margin: "6px 0 4px" }}>
      {p.palette.map((c) => (
        <span key={c.hex} title={c.name} style={{ background: c.hex, flex: c.share / total }} />
      ))}
    </div>
  );
}

function Hover({ p, byKey }: { p: AtlasPoint; byKey: Map<string, AtlasPoint> }) {
  return (
    <div style={{ width: 230 }}>
      <div className="tt-title">{p.label}</div>
      <div className="muted">
        {p.kind === "series" ? `TV series, ${p.episodes} episode${p.episodes === 1 ? "" : "s"} averaged` : "Film"}
        {p.year ? ` · ${p.year}` : ""}
      </div>
      <PaletteBar p={p} />
      {p.directors.length > 0 && <div className="muted">dir. {p.directors.join(", ")}</div>}
      <div className="tt-row" style={{ marginTop: 4 }}>
        <span className="muted">Distinctiveness</span>
        <span>{Math.round(p.distinctiveness)}</span>
      </div>
      {p.nearest.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <div className="muted">Closest looks</div>
          {p.nearest.map((n) => (
            <div className="tt-row" key={n.key}>
              <span>{byKey.get(n.key)?.label ?? ""}</span>
              <span className="muted">{Math.round(n.similarity)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="faint small" style={{ marginTop: 6 }}>
        {p.kind === "series" ? "Click to show its episodes" : "Click to open"}
      </div>
    </div>
  );
}

interface View {
  k: number;
  tx: number;
  ty: number;
}
const HOME: View = { k: 1, tx: 0, ty: 0 };

export function StyleMap({
  atlas,
  colorBy,
  byKey,
  expanded,
  onToggle,
  showEpisodes,
}: {
  atlas: Atlas;
  colorBy: ColorBy;
  byKey: Record<string, MetricDef>;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  showEpisodes: boolean;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<View>(HOME);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const navigate = useNavigate();

  const pts = atlas.points;
  const n = pts.length;
  const index = useMemo(() => new globalThis.Map(pts.map((p) => [p.key, p])), [pts]);

  // Plot geometry: room on the left for the vertical axis words, top and bottom for the rest.
  const m = { l: 34, r: 16, t: 20, b: 34 };
  const pw = Math.max(120, width - m.l - m.r);
  const eps = atlas.episodes.filter((e) => (showEpisodes || expanded.has(e.series)) && index.has(e.series));
  const xs = [...pts.map((p) => p.x), ...eps.map((e) => e.x)];
  const ys = [...pts.map((p) => p.y), ...eps.map((e) => e.y)];
  const lo = (v: number[]) => (v.length ? Math.min(...v) : -1);
  const hi = (v: number[]) => (v.length ? Math.max(...v) : 1);
  const padded = (a: number, b: number): [number, number] => {
    const span = Math.max(b - a, 0.5);
    const mid = (a + b) / 2;
    return [mid - span * 0.58, mid + span * 0.58];
  };
  const dx = padded(lo(xs), hi(xs));
  const dy = padded(lo(ys), hi(ys));
  const aspect = (dy[1] - dy[0]) / (dx[1] - dx[0]);
  const ph = clamp(pw * aspect, width < 520 ? 300 : 340, width < 520 ? 520 : 600);
  const height = ph + m.t + m.b;
  const sx = linear(dx, [m.l, m.l + pw]);
  const sy = linear(dy, [m.t + ph, m.t]);
  const px = (x: number) => sx(x) * view.k + view.tx;
  const py = (y: number) => sy(y) * view.k + view.ty;

  // Colors.
  // With only a few titles the map is about their episodes, and two near-neutral shows would both come
  // out grey in their own colors: give each title a categorical color instead, so the clusters read.
  const byTitle = colorBy === "film" && atlas.layout === "episodes";
  const key = (p: AtlasPoint): string | null =>
    byTitle ? p.label : colorBy === "director" ? (p.directors[0] ?? null) : colorBy === "franchise" ? p.franchise : null;
  const slots = assignSlots(pts.map(key), SCATTER_SLOTS);
  const decades = [...new Set(pts.map(decadeOf).filter((d): d is number => d != null))].sort();
  const isOther = (p: AtlasPoint) => (byTitle || colorBy === "director" || colorBy === "franchise") && !slots.has(key(p) ?? "");
  const fill = (p: AtlasPoint): string => {
    if (colorBy === "film" && !byTitle) return characteristicHex(p.palette, "var(--other)");
    if (colorBy === "decade") {
      const d = decadeOf(p);
      if (d == null) return "var(--other)";
      const t = decades.length > 1 ? (decades.indexOf(d) / (decades.length - 1)) * 100 : 50;
      return `color-mix(in oklab, var(--seq-3) ${t.toFixed(0)}%, var(--seq-1))`;
    }
    const s = slots.get(key(p) ?? "");
    return s == null ? "var(--other)" : seriesVar(s);
  };

  const r = n > 150 ? 4 : n > 40 ? 5 : 6.5;
  const rs = r + 2.5; // a show is a larger dot with a ring around it
  const radius = (p: AtlasPoint) => (p.kind === "series" ? rs : r);

  // Zoom and pan. Wheel zooms with ctrl/cmd (or a trackpad pinch) so the page still scrolls.
  const zoomAt = (cx: number, cy: number, factor: number) =>
    setView((v) => {
      const k = clamp(v.k * factor, 1, 10);
      if (k === 1) return HOME;
      const f = k / v.k;
      return { k, tx: cx - (cx - v.tx) * f, ty: cy - (cy - v.ty) * f };
    });
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoomAt(e.clientX - b.left, e.clientY - b.top, Math.exp(-e.deltaY * 0.01));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Neighbors of the hovered title.
  const hovered = hover ? index.get(hover) : undefined;
  const near = new Set(hovered?.nearest.map((x) => x.key) ?? []);
  const lit = (p: AtlasPoint) => !hovered || p.key === hovered.key || near.has(p.key);

  // Labels: the hovered title and its neighbors first, then the most distinctive, each placed at
  // the first of 8 spots that overlaps no other label or dot; otherwise skipped.
  const labels = useMemo(() => {
    const out = new globalThis.Map<string, Placed>();
    const showAll = n <= 30 || view.k >= 2.5 || (n <= 80 && view.k >= 1.6);
    const inside = (cx: number, cy: number) => cx > m.l - 4 && cx < m.l + pw + 4 && cy > m.t - 4 && cy < m.t + ph + 4;
    const dots = pts
      .map((p) => ({ p, cx: sx(p.x) * view.k + view.tx, cy: sy(p.y) * view.k + view.ty }))
      .filter((d) => inside(d.cx, d.cy));
    const order = [...dots].sort((a, b) => {
      const rank = (p: AtlasPoint) => (hovered && p.key === hovered.key ? 0 : hovered && near.has(p.key) ? 1 : 2);
      return rank(a.p) - rank(b.p) || b.p.distinctiveness - a.p.distinctiveness;
    });
    const boxes: Box[] = [];
    const bounds: Box = [m.l - 2, m.t - 2, pw + 4, ph + 4];
    const within = (b: Box) => b[0] >= bounds[0] && b[1] >= bounds[1] && b[0] + b[2] <= bounds[0] + bounds[2] && b[1] + b[3] <= bounds[1] + bounds[3];
    for (const { p, cx, cy } of order) {
      const forced = hovered && (p.key === hovered.key || near.has(p.key));
      if (!showAll && !forced) continue;
      const text = p.label.length > 26 ? `${p.label.slice(0, 25)}…` : p.label;
      const w = labelWidth(text);
      const rr = (p.kind === "series" ? rs : r) + 1;
      const free = candidates(cx, cy, rr, w).find(
        (c) =>
          within(c) &&
          !boxes.some((b) => overlaps(c, b, 2)) &&
          !dots.some((d) => d.p.key !== p.key && circleHits(d.cx, d.cy, radius(d.p) + 2, c)),
      );
      const spot = free ?? (p.key === hovered?.key ? candidates(cx, cy, rr, w)[0] : undefined);
      if (!spot) continue;
      boxes.push(spot);
      const anchor = spot.anchor;
      out.set(p.key, {
        text,
        anchor,
        x: anchor === "start" ? spot[0] : anchor === "end" ? spot[0] + spot[2] : spot[0] + spot[2] / 2,
        y: spot[1] + spot[3] - 3,
      });
    }
    return out;
    // biome-ignore lint/correctness/useExhaustiveDependencies: placement depends on geometry and hover only
  }, [pts, view, width, hover, colorBy]);

  // Draw order: "other" first so named categories sit on top; the hovered title last.
  const drawn = [...pts].sort((a, b) => Number(isOther(b)) - Number(isOther(a)) || a.distinctiveness - b.distinctiveness);
  if (hovered) drawn.push(...drawn.splice(drawn.indexOf(hovered), 1));

  const xw = axisEnds(atlas.axes.x, byKey);
  const yw = axisEnds(atlas.axes.y, byKey);
  const grid = [0.25, 0.5, 0.75];
  const open = (p: AtlasPoint) => (p.kind === "series" ? onToggle(p.key) : navigate(pointHref(p)));
  const showTip = (e: { clientX: number; clientY: number }, content: ReactNode) => setTip({ x: e.clientX, y: e.clientY, content });
  const episodes = eps;

  return (
    <div className="chart atlas-map" ref={wrap}>
      <div className="atlas-ctl" role="group" aria-label="Zoom">
        <button type="button" className="btn small ghost" aria-label="Zoom in" onClick={() => zoomAt(m.l + pw / 2, m.t + ph / 2, 1.6)}>
          +
        </button>
        <button type="button" className="btn small ghost" aria-label="Zoom out" onClick={() => zoomAt(m.l + pw / 2, m.t + ph / 2, 1 / 1.6)}>
          −
        </button>
        {view.k > 1 && (
          <button type="button" className="btn small ghost" onClick={() => setView(HOME)}>
            Reset
          </button>
        )}
      </div>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="group"
        aria-label="Style map: titles that look alike are close together"
        style={{ touchAction: "none", display: "block" }}
      >
        <defs>
          <clipPath id="atlas-plot">
            <rect x={m.l} y={m.t} width={pw} height={ph} />
          </clipPath>
        </defs>
        <rect x={0} y={0} width={width} height={height} rx={8} fill="var(--surface-1)" />
        {grid.map((g) => (
          <g key={g} stroke="var(--grid)" strokeWidth={1} opacity={g === 0.5 ? 1 : 0.55}>
            <line x1={m.l + pw * g} x2={m.l + pw * g} y1={m.t} y2={m.t + ph} />
            <line x1={m.l} x2={m.l + pw} y1={m.t + ph * g} y2={m.t + ph * g} />
          </g>
        ))}
        <rect x={m.l} y={m.t} width={pw} height={ph} fill="none" stroke="var(--grid)" />
        {/* Axis words: what moving toward each end of the map means. */}
        {xw && (
          <>
            <text className="axis-word" x={m.l} y={height - 12}>
              ← {xw.lo}
            </text>
            <text className="axis-word" x={m.l + pw} y={height - 12} textAnchor="end">
              {xw.hi} →
            </text>
          </>
        )}
        {yw && (
          <>
            <text className="axis-word" transform={`translate(14 ${m.t + ph}) rotate(-90)`}>
              ← {yw.lo}
            </text>
            <text className="axis-word" transform={`translate(14 ${m.t}) rotate(-90)`} textAnchor="end">
              {yw.hi} →
            </text>
          </>
        )}
        {/* Background: drag to pan when zoomed. */}
        <rect
          x={m.l}
          y={m.t}
          width={pw}
          height={ph}
          fill="transparent"
          style={{ cursor: view.k > 1 ? "grab" : "default" }}
          onPointerDown={(e) => {
            if (view.k <= 1) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const k = view.k;
            const tx = clamp(d.tx + e.clientX - d.x, -(k - 1) * (m.l + pw), 0);
            const ty = clamp(d.ty + e.clientY - d.y, -(k - 1) * (m.t + ph), 0);
            setView({ k, tx, ty });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerEnter={() => {
            setHover(null);
            setTip(null);
          }}
        />
        <g clipPath="url(#atlas-plot)">
          {/* Lines from the hovered title to its closest looks. */}
          {hovered &&
            hovered.nearest.map((nb) => {
              const q = index.get(nb.key);
              return q ? (
                <line
                  key={nb.key}
                  x1={px(hovered.x)}
                  y1={py(hovered.y)}
                  x2={px(q.x)}
                  y2={py(q.y)}
                  stroke="var(--ink-2)"
                  strokeWidth={1}
                  opacity={0.7}
                  pointerEvents="none"
                />
              ) : null;
            })}
          {/* Episodes of expanded shows, as small satellites. */}
          {episodes.map((e) => {
            const parent = index.get(e.series);
            if (!parent) return null;
            const cx = px(e.x);
            const cy = py(e.y);
            const code = episodeOf(e.title)?.code ?? e.title;
            return (
              <g
                key={e.id}
                style={{ cursor: "pointer", opacity: hovered && hovered.key !== parent.key ? 0.25 : 1 }}
                onClick={() => navigate(`/films/${e.id}`)}
                onPointerMove={(ev) => showTip(ev, <div className="tt-title">{e.title}</div>)}
                onPointerLeave={() => setTip(null)}
              >
                <line x1={px(parent.x)} y1={py(parent.y)} x2={cx} y2={cy} stroke={fill(parent)} strokeWidth={1} opacity={0.5} />
                <circle cx={cx} cy={cy} r={8} fill="transparent" />
                <circle cx={cx} cy={cy} r={3.2} fill={fill(parent)} stroke="var(--ink)" strokeOpacity={0.35} />
                {(episodes.length <= 30 || hovered?.key === parent.key) && (
                  <text className="atlas-label" x={cx + 6} y={cy + 4} style={{ fontSize: 10 }}>
                    {code}
                  </text>
                )}
              </g>
            );
          })}
          {drawn.map((p) => {
            const cx = px(p.x);
            const cy = py(p.y);
            const series = p.kind === "series";
            const dim = !lit(p);
            const on = expanded.has(p.key);
            return (
              <g
                key={p.key}
                className="atlas-pt"
                role="link"
                tabIndex={0}
                aria-label={`${p.label}${series ? `, TV series, ${p.episodes} episodes` : ""}${p.year ? `, ${p.year}` : ""}`}
                style={{ cursor: "pointer", opacity: dim ? 0.22 : 1, transition: "opacity 120ms" }}
                onClick={() => open(p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open(p);
                  }
                }}
                onFocus={() => setHover(p.key)}
                onBlur={() => setHover(null)}
                onPointerEnter={() => setHover(p.key)}
                onPointerMove={(e) => showTip(e, <Hover p={p} byKey={index} />)}
                onPointerLeave={() => {
                  setHover(null);
                  setTip(null);
                }}
              >
                <circle cx={cx} cy={cy} r={radius(p) + 5} fill="transparent" />
                {series && (
                  <circle cx={cx} cy={cy} r={rs + 3.5} fill="none" stroke="var(--ink-2)" strokeWidth={on ? 2 : 1.4} />
                )}
                <circle cx={cx} cy={cy} r={radius(p)} fill={fill(p)} stroke="var(--ink)" strokeOpacity={0.4} strokeWidth={1} />
                {hovered?.key === p.key && <circle cx={cx} cy={cy} r={radius(p) + (series ? 7 : 4)} fill="none" stroke="var(--ink)" strokeWidth={1.5} />}
                {hovered && near.has(p.key) && <circle cx={cx} cy={cy} r={radius(p) + (series ? 7 : 4)} fill="none" stroke="var(--ink-2)" strokeWidth={1} strokeDasharray="2 2" />}
              </g>
            );
          })}
          {[...labels.entries()].map(([k, l]) => {
            const p = index.get(k);
            if (!p) return null;
            const emph = hovered && (k === hovered.key || near.has(k));
            return (
              <text
                key={k}
                className="atlas-label"
                x={l.x}
                y={l.y}
                textAnchor={l.anchor}
                style={{ opacity: hovered && !emph ? 0.25 : 1, fill: emph ? "var(--ink)" : undefined, fontStyle: p.kind === "series" ? "italic" : undefined }}
              >
                {l.text}
              </text>
            );
          })}
        </g>
      </svg>
      <div className="legend" style={{ marginTop: 6, gap: 14, flexWrap: "wrap" }}>
        <span className="key">
          <svg width={14} height={14} aria-hidden="true">
            <circle cx={7} cy={7} r={5} fill="var(--other)" stroke="var(--ink)" strokeOpacity={0.4} />
          </svg>
          Film
        </span>
        <span className="key">
          <svg width={22} height={22} aria-hidden="true">
            <circle cx={11} cy={11} r={9.5} fill="none" stroke="var(--ink-2)" strokeWidth={1.4} />
            <circle cx={11} cy={11} r={6.5} fill="var(--other)" stroke="var(--ink)" strokeOpacity={0.4} />
          </svg>
          TV series (episodes averaged; click to see them)
        </span>
        {colorBy === "film" && !byTitle && (
          <span>Dot color is the title's most characteristic color; episodes take their series' color.</span>
        )}
        {byTitle &&
          [...slots.entries()].map(([name, s]) => (
            <span className="key" key={name}>
              <span className="sw" style={{ background: seriesVar(s), borderRadius: "50%" }} />
              {name}
            </span>
          ))}
        {colorBy === "decade" && decades.length > 0 && (
          <span className="key">
            {decades[0]}s
            <span style={{ width: 120, height: 8, borderRadius: 4, background: "linear-gradient(90deg, var(--seq-1), var(--seq-3))" }} />
            {decades[decades.length - 1]}s
          </span>
        )}
        {(colorBy === "director" || colorBy === "franchise") && (
          <>
            {[...slots.entries()].map(([name, s]) => (
              <span className="key" key={name}>
                <span className="sw" style={{ background: seriesVar(s), borderRadius: "50%" }} />
                {name}
              </span>
            ))}
            <span className="key">
              <span className="sw" style={{ background: "var(--other)", borderRadius: "50%" }} />
              all others
            </span>
          </>
        )}
      </div>
      <Tooltip tip={tip} className="hover-card-tip" />
    </div>
  );
}
