/** Chart cards: the film page's Measurements, Shot pacing and color timeline, the comparison charts
 * and the library in numbers, drawn on a canvas in the same look as the other share cards.
 *
 * Chart rules (docs/DESIGN.md §4): one y-axis, text in ink colors, a legend whenever there are two
 * or more series, at most three categorical colors plus a neutral "other". Measure names, units and
 * ranges come from the metric definitions, never from here. */
import { api, type MetricDef, type MetricValue, type Mood, type Season, type Series } from "../api";
import { assignSlots, SCATTER_SLOTS, SERIES_DARK, SERIES_LIGHT } from "./color";
import { episodeOf, metricValue, seasonOf, shortCode, unitLabel } from "./format";
import type { LibraryCounts, Superlative } from "./libraryStats";
import { tickTimes } from "./look";
import { cutRate, median, pacingSentences, shotStats } from "./pacing";
import { cardSwatches, drawFooter, FONT, MONO, roundRect, type Theme, wrap } from "./paletteCard";
import { extent, linear, niceDomain, ticks } from "./scale";
import { cardTitle, chips, type DrawOptions, heading, setup, sub } from "./shareCards";
import { smoothSeries } from "./smooth";
import { paintBars } from "./lookCards";
import { axisLabels, seasonRuns } from "./episodes";
import type { OverlayPlan } from "./overlay";

// ---------------------------------------------------------------------------------------------
// Shared pieces

/** The first three categorical slots for the card's theme; the rest share the neutral "other". */
export function slotColors(o: Pick<DrawOptions, "theme">): string[] {
  return (o.theme === "dark" ? SERIES_DARK : SERIES_LIGHT).slice(0, SCATTER_SLOTS);
}

function layout(canvas: HTMLCanvasElement, o: DrawOptions) {
  const s = setup(canvas, o);
  const wide = o.format === "wide";
  const pad = wide ? 64 : 72;
  const footerY = s.H - pad;
  return { ...s, wide, story: o.format === "story", pad, w: s.W - pad * 2, footerY, footerTop: footerY - 50, fs: wide ? 24 : 28 };
}

export interface LegendItem {
  label: string;
  color: string;
  kind: "line" | "dash" | "dot" | "tick" | "band";
}

/** Legend entries flowing across `w`, ink text with a small key each. Returns the bottom y. */
export function drawLegend(ctx: CanvasRenderingContext2D, t: Theme, items: LegendItem[], x: number, y: number, w: number, size: number): number {
  ctx.font = `500 ${size}px ${FONT}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  let cx = x;
  let cy = y;
  const key = size * 1.5;
  for (const it of items) {
    const label = wrap(ctx, it.label, Math.max(80, w - key - 10), 1)[0] ?? "";
    const tw = ctx.measureText(label).width;
    if (cx > x && cx + key + 8 + tw > x + w) {
      cx = x;
      cy += size * 1.6;
    }
    const my = cy - size * 0.32;
    ctx.strokeStyle = it.color;
    ctx.fillStyle = it.color;
    ctx.lineWidth = Math.max(3, size * 0.14);
    if (it.kind === "dot") {
      ctx.beginPath();
      ctx.arc(cx + key / 2, my, size * 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.kind === "tick") {
      ctx.lineWidth = Math.max(3, size * 0.16);
      ctx.beginPath();
      ctx.moveTo(cx + key / 2, my - size * 0.45);
      ctx.lineTo(cx + key / 2, my + size * 0.45);
      ctx.stroke();
    } else if (it.kind === "band") {
      ctx.globalAlpha = 0.5;
      roundRect(ctx, cx, my - size * 0.14, key, size * 0.28, size * 0.14);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      if (it.kind === "dash") ctx.setLineDash([size * 0.3, size * 0.25]);
      ctx.beginPath();
      ctx.moveTo(cx, my);
      ctx.lineTo(cx + key, my);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = t.ink;
    ctx.fillText(label, cx + key + 8, cy);
    cx += key + 8 + tw + size * 1.4;
  }
  return cy + size * 0.5;
}

export interface Line {
  values: (number | null)[];
  color: string;
  width?: number;
  dash?: number[];
  alpha?: number;
  /** Fill down to the baseline. */
  fill?: boolean;
}

export interface ChartBox {
  x: number;
  y: number;
  w: number;
  /** Including the x-axis labels under the plot. */
  h: number;
}

/** A line chart with one y-axis: gridlines, y labels in the gutter, x tick labels underneath.
 * Values are spread over [0, 1] of the width by bin center. Returns the plot rectangle. */
export function drawLines(
  ctx: CanvasRenderingContext2D,
  t: Theme,
  lines: Line[],
  o: { box: ChartBox; gutter: number; dom: [number, number]; yFmt: (v: number) => string; xTicks: { at: number; label: string }[]; font: number },
): { px: number; py: number; pw: number; ph: number } {
  const { box, gutter, dom, font } = o;
  const px = box.x + gutter;
  const pw = box.w - gutter;
  const py = box.y + font * 0.6;
  const ph = box.h - font * 2.4;
  const y = linear(dom, [py + ph, py]);
  ctx.textBaseline = "alphabetic";
  ctx.font = `500 ${font}px ${MONO}`;
  ctx.lineWidth = 1.5;
  for (const v of ticks(dom[0], dom[1], 4)) {
    const yy = y(v);
    ctx.strokeStyle = t.line;
    ctx.beginPath();
    ctx.moveTo(px, yy);
    ctx.lineTo(px + pw, yy);
    ctx.stroke();
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.fillText(o.yFmt(v), px - 12, yy + font * 0.35);
  }
  ctx.textAlign = "left";
  ctx.save();
  ctx.beginPath();
  ctx.rect(px - 2, py - 4, pw + 4, ph + 8);
  ctx.clip();
  for (const ln of lines) {
    const n = ln.values.length;
    if (n === 0) continue;
    const xi = (i: number) => px + ((i + 0.5) / n) * pw;
    ctx.globalAlpha = ln.alpha ?? 1;
    ctx.strokeStyle = ln.color;
    ctx.fillStyle = ln.color;
    ctx.lineWidth = ln.width ?? 4;
    ctx.lineJoin = "round";
    ctx.setLineDash(ln.dash ?? []);
    // One path per unbroken run, so excluded stretches stay gaps.
    let run: [number, number][] = [];
    const flush = () => {
      if (run.length > 1) {
        if (ln.fill) {
          ctx.globalAlpha = (ln.alpha ?? 1) * 0.18;
          ctx.beginPath();
          ctx.moveTo(run[0]![0], py + ph);
          for (const [a, b] of run) ctx.lineTo(a, b);
          ctx.lineTo(run[run.length - 1]![0], py + ph);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = ln.alpha ?? 1;
        }
        ctx.beginPath();
        run.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
        ctx.stroke();
      }
      run = [];
    };
    ln.values.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) flush();
      else run.push([xi(i), y(v)]);
    });
    flush();
  }
  ctx.restore();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.font = `500 ${font}px ${MONO}`;
  ctx.fillStyle = t.muted;
  ctx.strokeStyle = t.faint;
  ctx.lineWidth = 2;
  for (const tk of o.xTicks) {
    const tx = px + tk.at * pw;
    ctx.beginPath();
    ctx.moveTo(tx, py + ph + 4);
    ctx.lineTo(tx, py + ph + 4 + font * 0.4);
    ctx.stroke();
    ctx.textAlign = tk.at <= 0.001 ? "left" : tk.at >= 0.999 ? "right" : "center";
    ctx.fillText(tk.label, tx, py + ph + font * 1.7);
  }
  ctx.textAlign = "left";
  return { px, py, pw, ph };
}

const shareTicks = (): { at: number; label: string }[] => [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: at === 0 ? "start" : at === 1 ? "end" : `${Math.round(at * 100)}%` }));

/** Single-line caption under or over a chart, in the muted ink; returns the bottom y. */
function caption(ctx: CanvasRenderingContext2D, t: Theme, text: string, x: number, y: number, w: number, size: number, lines = 2): number {
  ctx.font = `500 ${size}px ${FONT}`;
  ctx.fillStyle = t.muted;
  ctx.textAlign = "left";
  const ls = wrap(ctx, text, w, lines);
  ls.forEach((ln, i) => ctx.fillText(ln, x, y + size * (i + 1) * 1.3));
  return y + size * ls.length * 1.3 + size * 0.3;
}

/** The first sentence of a metric's "how to read higher" text, e.g. "Higher is lighter." */
export function firstSentence(s: string): string {
  const m = /^(.*?[.!?])(\s|$)/.exec(s.trim());
  return (m?.[1] ?? s).trim();
}

// ---------------------------------------------------------------------------------------------
// Film: measurements

export interface MeasureFilm {
  title: string;
  episode_title?: string | null;
  year: number | null;
  directors: string[];
  metrics_full: Record<string, MetricValue>;
}

/** How many measure rows fit, and in how many columns. Pure, so it can be tested. */
export function measureRows(n: number, avail: number, columns: number, minRow: number, maxRow: number): { shown: number; rowH: number; perCol: number } {
  if (n === 0) return { shown: 0, rowH: 0, perCol: 0 };
  let perCol = Math.ceil(n / columns);
  const fit = Math.max(1, Math.floor(avail / minRow));
  if (perCol > fit) perCol = fit;
  const rowH = Math.min(maxRow, avail / perCol);
  return { shown: Math.min(n, perCol * columns), rowH, perCol };
}

/** Each measure of the film as a value on its fixed range, with the P10 to P90 spread of its moments. */
export async function drawMeasurementsCard(canvas: HTMLCanvasElement, film: MeasureFilm, defs: MetricDef[], o: DrawOptions) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  const accent = slotColors(o)[0] as string;
  let y = heading(ctx, t, "measurements", cardTitle(film), sub(film), pad, pad, w, wide ? 50 : story ? 68 : 60) + 18;
  y = drawLegend(
    ctx,
    t,
    [
      { label: "film value", color: t.ink, kind: "tick" },
      { label: "middle 80% of its moments", color: accent, kind: "band" },
    ],
    pad,
    y + 22,
    w,
    wide ? 19 : 22,
  );
  const rows = defs.filter((d) => film.metrics_full[d.key]);
  const columns = wide ? 2 : 1;
  const colGap = 56;
  const cw = (w - colGap * (columns - 1)) / columns;
  const top = y + 14;
  const { shown, rowH, perCol } = measureRows(rows.length, footerTop - top, columns, 56, story ? 118 : 96);
  rows.slice(0, shown).forEach((def, i) => {
    const v = film.metrics_full[def.key] as MetricValue;
    const col = Math.floor(i / perCol);
    const rx = pad + col * (cw + colGap);
    const ry = top + (i % perCol) * rowH;
    const nf = Math.max(18, Math.min(wide ? 22 : 27, rowH * 0.3));
    ctx.textAlign = "left";
    ctx.font = `600 ${nf}px ${FONT}`;
    ctx.fillStyle = t.ink;
    // The value and its unit, right-aligned; the name takes what is left.
    const unit = unitLabel(def);
    ctx.font = `500 ${nf * 0.7}px ${FONT}`;
    const uw = unit ? ctx.measureText(unit).width + 8 : 0;
    ctx.textAlign = "right";
    if (unit) {
      ctx.fillStyle = t.muted;
      ctx.fillText(unit, rx + cw, ry + nf);
    }
    ctx.font = `700 ${nf * 1.05}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(metricValue(def, v.value), rx + cw - uw, ry + nf);
    ctx.textAlign = "left";
    ctx.font = `600 ${nf}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(wrap(ctx, def.name, cw * 0.62, 1)[0] ?? "", rx, ry + nf);
    let ty = ry + nf + 12;
    if (rowH >= 76) {
      const ds = Math.round(nf * 0.72);
      ctx.font = `500 ${ds}px ${FONT}`;
      ctx.fillStyle = t.muted;
      ctx.fillText(wrap(ctx, firstSentence(def.direction), cw, 1)[0] ?? "", rx, ry + nf + ds * 1.25);
      ty += ds * 1.35;
    }
    // The track: the fixed range with its ends labeled, the P10–P90 band and the film's value.
    const ef = Math.max(14, nf * 0.62);
    ctx.font = `500 ${ef}px ${MONO}`;
    const lo = metricValue(def, def.range[0]);
    const hi = metricValue(def, def.range[1]);
    const lw = Math.max(ctx.measureText(lo).width, ctx.measureText(hi).width) + 10;
    const tx = rx + lw;
    const tw = cw - lw * 2;
    const th = 10;
    const cy = ty + th / 2 + 4;
    ctx.fillStyle = t.faint;
    ctx.textAlign = "right";
    ctx.fillText(lo, tx - 10, cy + ef * 0.35);
    ctx.textAlign = "left";
    ctx.fillText(hi, tx + tw + 10, cy + ef * 0.35);
    const x = linear(def.range, [tx, tx + tw]);
    const c = (n: number) => Math.min(tx + tw, Math.max(tx, x(n)));
    ctx.fillStyle = t.line;
    roundRect(ctx, tx, cy - th / 2, tw, th, th / 2);
    ctx.fill();
    if (def.signed && def.range[0] < 0 && def.range[1] > 0) {
      ctx.fillStyle = t.faint;
      ctx.fillRect(x(0) - 1, cy - th, 2, th * 2);
    }
    if (v.p10 != null && v.p90 != null) {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = accent;
      const a = c(v.p10);
      roundRect(ctx, a, cy - th / 2 - 1, Math.max(4, c(v.p90) - a), th + 2, (th + 2) / 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = t.ink;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(c(v.value), cy - 14);
    ctx.lineTo(c(v.value), cy + 14);
    ctx.stroke();
    ctx.lineCap = "butt";
  });
  if (rows.length > shown) {
    ctx.font = `500 ${wide ? 18 : 20}px ${FONT}`;
    ctx.fillStyle = t.faint;
    ctx.textAlign = "left";
    ctx.fillText(`+ ${rows.length - shown} more measures on the film page`, pad, footerTop + 6);
  }
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "measured against fixed scales");
}

// ---------------------------------------------------------------------------------------------
// Film: shot pacing

export interface PacingFilm {
  title: string;
  episode_title?: string | null;
  year: number | null;
  directors: string[];
  cuts: number[] | null;
  duration: number | null;
  creditsStart?: number | null;
  moods: Mood[];
  deep: boolean;
}

/** Where the cut statistics stop: the credits, when there are any, else the runtime. */
export function pacingEnd(duration: number, creditsStart?: number | null): number {
  return creditsStart && creditsStart > 0 && creditsStart < duration ? creditsStart : duration;
}

export async function drawPacingCard(canvas: HTMLCanvasElement, film: PacingFilm, o: DrawOptions) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  const accent = slotColors(o)[0] as string;
  const dur = film.duration ?? 0;
  const end = pacingEnd(dur, film.creditsStart);
  let y = heading(ctx, t, "shot pacing", cardTitle(film), sub(film), pad, pad, w, wide ? 50 : story ? 68 : 60) + 26;
  const stats = shotStats(film.cuts, end);
  const rate = film.cuts && end > 0 ? cutRate(film.cuts, end, 240) : [];
  const med = median(rate);
  const tiles: { big: string; label: string }[] = [];
  if (stats) {
    tiles.push({ big: stats.shots.toLocaleString("en"), label: "shots" });
    tiles.push({ big: `${stats.medianLength >= 10 ? Math.round(stats.medianLength) : stats.medianLength.toFixed(1)} s`, label: "median shot length" });
  }
  if (med > 0) tiles.push({ big: med >= 10 ? String(Math.round(med)) : med.toFixed(1), label: "cuts a minute, median" });
  const th = wide ? 120 : story ? 170 : 150;
  const gap = 18;
  const tw = (w - gap * (tiles.length - 1)) / Math.max(1, tiles.length);
  tiles.forEach((tile, i) => {
    const tx = pad + i * (tw + gap);
    ctx.fillStyle = t.line;
    roundRect(ctx, tx, y, tw, th, 20);
    ctx.fill();
    const big = Math.min(th * 0.42, tw * 0.26);
    ctx.font = `800 ${big}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(tile.big, tx + 24, y + 22 + big * 0.95);
    ctx.font = `500 ${wide ? 19 : 22}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(wrap(ctx, tile.label, tw - 48, 1)[0] ?? "", tx + 24, y + th - 22);
  });
  y += th + 26;
  // The sentences are measured first so the chart takes whatever is left.
  const ss = story ? 30 : wide ? 22 : 27;
  ctx.font = `500 ${ss}px ${FONT}`;
  const sentences = pacingSentences({ cuts: film.cuts, duration: film.duration, creditsStart: film.creditsStart, moods: film.moods, deep: film.deep }).slice(0, 2);
  const lines = sentences.flatMap((s) => wrap(ctx, s, w, 2));
  const textH = lines.length ? lines.length * ss * 1.35 + 24 : 0;
  const legendH = wide ? 40 : 50;
  const chartH = Math.max(140, footerTop - y - textH - legendH - 14);
  y = drawLegend(
    ctx,
    t,
    [
      { label: "cuts a minute", color: accent, kind: "line" },
      { label: `film median, ${med.toFixed(1)}`, color: t.muted, kind: "dash" },
    ],
    pad,
    y + 20,
    w,
    wide ? 19 : 22,
  );
  const top = Math.max(1, Math.ceil(Math.max(...rate, med * 1.2, 1) / 5) * 5);
  const font = wide ? 17 : 20;
  drawLines(
    ctx,
    t,
    [
      { values: rate, color: accent, width: 5, fill: true },
      { values: rate.map(() => med), color: t.muted, width: 3, dash: [10, 9] },
    ],
    {
      box: { x: pad, y: y + 4, w, h: chartH },
      gutter: 64,
      dom: [0, top],
      yFmt: (v) => String(Math.round(v)),
      xTicks: tickTimes(end, wide ? 7 : 5),
      font,
    },
  );
  y += chartH + 14;
  ctx.font = `500 ${ss}px ${FONT}`;
  ctx.fillStyle = t.ink;
  ctx.textAlign = "left";
  lines.forEach((ln, i) => ctx.fillText(ln, pad, y + ss * (i + 1) * 1.3));
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "cuts smoothed over about 90 seconds");
}

// ---------------------------------------------------------------------------------------------
// Film: color across the film

export interface ColorFilm {
  id: number;
  title: string;
  episode_title?: string | null;
  year: number | null;
  directors: string[];
  strip: (string | null)[];
  duration?: number | null;
}

/** The barcode of the whole film with its brightness arc under it, on one shared time axis. */
export async function drawColorCard(canvas: HTMLCanvasElement, film: ColorFilm, series: Series | null, brightness: MetricDef | undefined, o: DrawOptions) {
  let s = series;
  if (!s) {
    try {
      const got = await api<Series>(`/films/${film.id}/series?bins=240`);
      if (got.strip.some((c) => c.length > 0)) s = got;
    } catch {
      /* the strip alone will do */
    }
  }
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  const accent = slotColors(o)[0] as string;
  let y = heading(ctx, t, "color across the film", cardTitle(film), sub(film), pad, pad, w, wide ? 50 : story ? 68 : 60) + 26;
  const gutter = 70;
  const font = wide ? 17 : 20;
  const px = pad + gutter;
  const pw = w - gutter;
  const arc = s?.metrics.brightness;
  const hasArc = !!arc && arc.some((v) => v != null);
  const room = footerTop - y - 36;
  const barH = Math.max(90, Math.min(story ? 520 : 380, hasArc ? room * 0.42 : room - font * 5));
  ctx.save();
  roundRect(ctx, px, y, pw, barH, 16);
  ctx.clip();
  ctx.fillStyle = t.line;
  ctx.fillRect(px, y, pw, barH);
  const { n, total } = paintBars(ctx, t, s, film.strip, px, y, pw, barH);
  ctx.restore();
  ctx.font = `600 ${font}px ${FONT}`;
  ctx.fillStyle = t.muted;
  ctx.textAlign = "right";
  ctx.fillText("colors", px - 12, y + barH / 2 + font * 0.35);
  ctx.textAlign = "left";
  y += barH + 22;
  const dur = s?.duration ?? film.duration ?? 0;
  const span = dur > 0 && total > 0 ? dur * (n / total) : 0;
  const xTicks = span > 0 ? tickTimes(span, wide ? 7 : 5) : shareTicks();
  if (hasArc && arc) {
    const name = brightness ? `${brightness.name}${unitLabel(brightness) ? `, ${unitLabel(brightness)}` : ""}` : "Brightness";
    y = drawLegend(ctx, t, [{ label: `${name} over the runtime`, color: accent, kind: "line" }], pad, y + font * 1.2, w, wide ? 19 : 22) + 8;
    const vals = smoothSeries(arc.slice(0, n || arc.length), 0.02);
    const ext = extent(vals) ?? [0, 100];
    const dom = niceDomain(Math.min(ext[0], ext[0] * 0.9), ext[1], 4);
    const h = Math.max(120, footerTop - y - 8);
    drawLines(ctx, t, [{ values: vals, color: accent, width: 5 }], { box: { x: pad, y, w, h }, gutter, dom, yFmt: (v) => metricValue(brightness, v).replace(/\.0(%?)$/, "$1"), xTicks, font });
  } else {
    ctx.font = `500 ${font}px ${MONO}`;
    ctx.fillStyle = t.muted;
    for (const tk of xTicks) {
      ctx.textAlign = tk.at <= 0.001 ? "left" : tk.at >= 0.999 ? "right" : "center";
      ctx.fillText(tk.label, px + tk.at * pw, y + font * 1.2);
    }
    ctx.textAlign = "left";
    caption(ctx, t, "One stripe per moment, the whole film beginning to end.", pad, y + font * 2, w, font + 2, 2);
  }
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "color over the runtime");
}

// ---------------------------------------------------------------------------------------------
// Compare

export interface RuntimeFilm {
  id: number;
  title: string;
  year: number | null;
  values: (number | null)[];
}

/** Colors for the films on a comparison: the first three get a slot, the rest are neutral. */
export function filmColors(n: number, o: Pick<DrawOptions, "theme">, other: string): string[] {
  const slots = slotColors(o);
  return Array.from({ length: n }, (_, i) => slots[i] ?? other);
}

const filmName = (f: { title: string; year: number | null }) => (f.year ? `${f.title} (${f.year})` : f.title);

/** The chosen measure over the share of runtime, drawn from the same `OverlayPlan` as the chart:
 * highlighted films in their slot colors with the rest grey and the median dashed, or (by season
 * or show) one colored median per group over faintly tinted episodes. */
export async function drawRuntimeCard(
  canvas: HTMLCanvasElement,
  films: RuntimeFilm[],
  def: MetricDef | undefined,
  metric: string,
  o: DrawOptions,
  plan: OverlayPlan,
  groupKeys: { label: string; slot: number | null }[] = [],
) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  const name = def?.name ?? metric.replace(/_/g, " ");
  const unit = def ? unitLabel(def) : "";
  const grouped = plan.mode === "group";
  const by = plan.groups[0]?.key.startsWith("show:") ? "show" : "season";
  const sub = grouped
    ? `${films.length} titles, one median per ${by}, lined up on the share of each runtime`
    : `${films.length} films, lined up on the share of each film's runtime`;
  let y = heading(ctx, t, "compare", `${name} over the runtime`, sub, pad, pad, w, wide ? 50 : story ? 66 : 58) + 22;
  const slots = slotColors(o);
  const colorOf = (slot: number | null | undefined) => (slot == null ? t.faint : (slots[slot] as string));
  const smooth = films.map((f) => smoothSeries(f.values));
  const ext = extent(smooth.flat()) ?? [0, 1];
  const dom = niceDomain(def?.signed ? Math.min(ext[0], 0) : Math.min(ext[0], ext[0] * 0.9), Math.max(ext[1], def?.signed ? 0 : ext[1]), 4);
  const items: LegendItem[] = [];
  const lines: Line[] = [];
  if (grouped) {
    films.forEach((_, i) => lines.push({ values: smooth[i] as (number | null)[], color: colorOf(plan.tint[i]), width: 3, alpha: 0.32 }));
    for (const g of [...plan.groups].sort((a, b) => Number(a.slot != null) - Number(b.slot != null)))
      lines.push({ values: g.median, color: colorOf(g.slot), width: g.slot != null ? 7 : 5, alpha: g.slot != null ? 1 : 0.8 });
    for (const k of groupKeys) items.push({ label: k.label, color: colorOf(k.slot), kind: "line" });
  } else {
    const order = films.map((_, i) => i).sort((a, b) => Number(plan.slot[a] != null) - Number(plan.slot[b] != null));
    for (const i of order) {
      const on = plan.slot[i] != null;
      lines.push({ values: smooth[i] as (number | null)[], color: colorOf(plan.slot[i]), width: on ? 6 : 3, alpha: on ? 1 : 0.7 });
    }
    if (plan.median) lines.push({ values: plan.median, color: t.ink, width: 4, dash: [14, 10], alpha: 0.85 });
    const colored = films.map((f, i) => ({ f, slot: plan.slot[i] ?? null })).filter((c) => c.slot != null).sort((a, b) => (a.slot as number) - (b.slot as number));
    for (const c of colored) items.push({ label: filmName(c.f), color: colorOf(c.slot), kind: "line" });
    const rest = films.length - colored.length;
    if (rest > 0) items.push({ label: colored.length ? `${rest} other film${rest === 1 ? "" : "s"}` : `${rest} film${rest === 1 ? "" : "s"}`, color: t.faint, kind: "line" });
    if (plan.median) items.push({ label: `median of all ${films.length}`, color: t.ink, kind: "dash" });
  }
  y = drawLegend(ctx, t, items, pad, y + 22, w, wide ? 20 : 24);
  if (unit) y = caption(ctx, t, `${name}, ${unit}`, pad, y - 6, w, wide ? 17 : 20, 1);
  const font = wide ? 17 : 20;
  const h = footerTop - y - 6;
  drawLines(ctx, t, lines, { box: { x: pad, y, w, h }, gutter: 72, dom, yFmt: (v) => metricValue(def, v).replace(/\.0(%?)$/, "$1"), xTicks: shareTicks(), font });
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "aligned on the share of runtime");
}

export interface SharedScaleFilm {
  title: string;
  year: number | null;
  metrics_full: Record<string, MetricValue>;
}

/** For each measure, one dot per film on the measure's own scale. */
export async function drawSharedScaleCard(canvas: HTMLCanvasElement, films: SharedScaleFilm[], defs: MetricDef[], o: DrawOptions) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  let y = heading(ctx, t, "compare", "Measurements on a shared scale", `${films.length} films, one dot each`, pad, pad, w, wide ? 50 : story ? 66 : 58) + 22;
  const colors = filmColors(films.length, o, t.faint);
  const colored = films.slice(0, SCATTER_SLOTS);
  const rest = films.length - colored.length;
  const items: LegendItem[] = colored.map((f, i) => ({ label: filmName(f), color: colors[i] as string, kind: "dot" }));
  if (rest > 0) items.push({ label: `${rest} other film${rest === 1 ? "" : "s"}`, color: t.faint, kind: "dot" });
  y = drawLegend(ctx, t, items, pad, y + 22, w, wide ? 20 : 24) + 6;
  const rows = defs.filter((d) => films.some((f) => f.metrics_full[d.key]));
  const columns = wide ? 2 : 1;
  const colGap = 56;
  const cw = (w - colGap * (columns - 1)) / columns;
  const { shown, rowH, perCol } = measureRows(rows.length, footerTop - y, columns, 74, story ? 150 : 120);
  rows.slice(0, shown).forEach((def, i) => {
    const rx = pad + Math.floor(i / perCol) * (cw + colGap);
    const ry = y + (i % perCol) * rowH;
    const nf = Math.max(18, Math.min(wide ? 22 : 26, rowH * 0.27));
    ctx.font = `600 ${nf}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.textAlign = "left";
    ctx.fillText(wrap(ctx, def.name, cw * 0.7, 1)[0] ?? "", rx, ry + nf);
    const unit = unitLabel(def);
    if (unit) {
      ctx.font = `500 ${nf * 0.72}px ${FONT}`;
      ctx.fillStyle = t.muted;
      ctx.textAlign = "right";
      ctx.fillText(unit, rx + cw, ry + nf);
      ctx.textAlign = "left";
    }
    const vals = films.map((f) => f.metrics_full[def.key]?.value);
    const e = extent(vals) ?? [0, 1];
    const dom = niceDomain(def.signed ? Math.min(e[0], 0) : Math.min(0, e[0]), Math.max(e[1], def.signed ? 0 : e[1]), 4);
    const x = linear(dom, [rx + 14, rx + cw - 14]);
    const cy = ry + nf + (rowH - nf) * 0.4;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x(dom[0]), cy);
    ctx.lineTo(x(dom[1]), cy);
    ctx.stroke();
    ctx.lineCap = "butt";
    const ef = Math.max(14, nf * 0.62);
    ctx.font = `500 ${ef}px ${MONO}`;
    ctx.fillStyle = t.muted;
    ctx.textAlign = "left";
    ctx.fillText(metricValue(def, dom[0]).replace(/\.0(%?)$/, "$1"), x(dom[0]) - 10, cy + ef * 1.8);
    ctx.textAlign = "right";
    ctx.fillText(metricValue(def, dom[1]).replace(/\.0(%?)$/, "$1"), x(dom[1]) + 10, cy + ef * 1.8);
    ctx.textAlign = "left";
    const r = Math.max(8, Math.min(13, rowH * 0.13));
    const order = films.map((_, k) => k).sort((a, b) => Number(a < SCATTER_SLOTS) - Number(b < SCATTER_SLOTS));
    for (const k of order) {
      const v = vals[k];
      if (v == null) continue;
      ctx.beginPath();
      ctx.arc(x(v), cy, r, 0, Math.PI * 2);
      ctx.fillStyle = colors[k] as string;
      ctx.globalAlpha = k < SCATTER_SLOTS ? 1 : 0.75;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = t.bg;
      ctx.stroke();
    }
  });
  if (rows.length > shown) {
    ctx.font = `500 ${wide ? 18 : 20}px ${FONT}`;
    ctx.fillStyle = t.faint;
    ctx.fillText(`+ ${rows.length - shown} more measures on the compare page`, pad, footerTop + 6);
  }
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "each measure on its own scale");
}

// ---------------------------------------------------------------------------------------------
// Series and groups

export interface MemberFilm {
  title: string;
  year: number | null;
  directors: string[];
  metrics_full: Record<string, MetricValue>;
}

export interface MembersGroup {
  name: string;
  series: boolean;
  /** Set at level 2 of a series page, when the card shows that season alone. */
  season: number | null;
  /** The card shows every season: this one gets a soft highlight (level 2, "All seasons"). */
  highlightSeason?: number | null;
}

/** The y range for the members' values and spreads: never padded past the measure's own range. */
export function memberDomain(values: number[], def?: Pick<MetricDef, "signed" | "range">): [number, number] {
  const ext = extent(values) ?? [0, 1];
  const lo = def?.signed ? Math.min(0, ext[0]) : ext[0] - (ext[1] - ext[0]) * 0.15;
  return niceDomain(def ? Math.max(def.range[0], lo) : lo, ext[1], 4);
}

/** The x label of a member: its episode code ("E03"; "S02E03" when `full`, for members spread over
 * several seasons), else its year. */
export function memberLabel(f: { title: string; year: number | null }, full = false): string {
  return (full ? episodeOf(f.title)?.code : shortCode(f.title)) ?? (f.year ? String(f.year) : "?");
}

/** True when the members are episodes of more than one season. */
export function spansSeasons(films: { title: string }[]): boolean {
  return new Set(films.map((f) => seasonOf(f.title)).filter((n) => n != null)).size > 1;
}

/** Every how-manyth label to print so labels of `labelPx` do not collide across `plotW`. */
export function labelStride(n: number, plotW: number, labelPx: number): number {
  if (n <= 0 || plotW <= 0) return 1;
  return Math.max(1, Math.ceil((n * labelPx) / plotW));
}

/** A color slot per member by its first director (the three most frequent get one); null = other. */
export function directorSlots(directors: (string | null)[]): { slot: (number | null)[]; names: string[] } {
  const slots = assignSlots(directors, SCATTER_SLOTS);
  const names: string[] = [];
  for (const [name, i] of slots) names[i] = name;
  return { slot: directors.map((d) => (d != null && slots.has(d) ? (slots.get(d) as number) : null)), names };
}

export function membersTitle(g: MembersGroup): string {
  return g.season != null ? `${g.name} · Season ${g.season}` : g.name;
}

/** The chosen measure across a group's members in order: one dot each with its P10 to P90 spread,
 * colored by director (three slots plus "other"). */
export async function drawMembersCard(canvas: HTMLCanvasElement, group: MembersGroup, films: MemberFilm[], def: MetricDef | undefined, metric: string, o: DrawOptions) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  const name = def?.name ?? metric.replace(/_/g, " ");
  const unit = def ? unitLabel(def) : "";
  const noun = group.series ? "episode" : "film";
  const subline = `${name}${unit ? `, ${unit}` : ""} · ${films.length} ${noun}${films.length === 1 ? "" : "s"}`;
  let y = heading(ctx, t, `${noun} by ${noun}`, membersTitle(group), subline, pad, pad, w, wide ? 50 : story ? 68 : 60) + 22;
  const colors = slotColors(o);
  const { slot, names } = directorSlots(films.map((f) => f.directors[0] ?? null));
  const hasOther = slot.some((s) => s == null);
  const items: LegendItem[] = names.map((n, i) => ({ label: n, color: colors[i] as string, kind: "dot" }));
  if (hasOther) items.push({ label: names.length ? "other or unknown director" : "director unknown", color: t.faint, kind: "dot" });
  items.push({ label: "middle 80% of its moments", color: t.muted, kind: "band" });
  y = drawLegend(ctx, t, items, pad, y + 22, w, wide ? 19 : 22) + 6;
  const vals = films.flatMap((f) => {
    const v = f.metrics_full[metric];
    return v ? [v.value, v.p10 ?? v.value, v.p90 ?? v.value] : [];
  });
  const dom = memberDomain(vals, def);
  const font = wide ? 17 : 20;
  const gutter = 72;
  const box = { x: pad, y, w, h: footerTop - y - 6 };
  const runs = seasonRuns(films);
  const multi = runs.length > 1 && spansSeasons(films);
  const head = multi ? font * 1.4 : 0; // room for the "Season N" labels above the plot
  const px = box.x + gutter;
  const pw = box.w - gutter;
  const py = box.y + font * 0.6 + head;
  const ph = box.h - font * 2.4 - head;
  const yy = linear(dom, [py + ph, py]);
  ctx.font = `500 ${font}px ${MONO}`;
  ctx.lineWidth = 1.5;
  for (const v of ticks(dom[0], dom[1], 4)) {
    ctx.strokeStyle = t.line;
    ctx.beginPath();
    ctx.moveTo(px, yy(v));
    ctx.lineTo(px + pw, yy(v));
    ctx.stroke();
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.fillText(metricValue(def, v).replace(/\.0(%?)$/, "$1"), px - 12, yy(v) + font * 0.35);
  }
  const n = Math.max(1, films.length);
  const step = pw / n;
  const xi = (i: number) => px + step * (i + 0.5);
  if (multi) {
    // The season in focus (level 2, "All seasons") is softly shaded; dividers and names mark the seasons.
    const focus = runs.find((r) => group.highlightSeason != null && r.season === group.highlightSeason);
    if (focus) {
      ctx.globalAlpha = 0.07;
      ctx.fillStyle = t.ink;
      ctx.fillRect(px + step * focus.start, py, step * (focus.end - focus.start + 1), ph);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 2;
    ctx.font = `600 ${font * 0.9}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.textAlign = "left";
    runs.forEach((r, k) => {
      const x0 = px + step * r.start;
      if (k > 0) {
        ctx.beginPath();
        ctx.moveTo(x0, py);
        ctx.lineTo(x0, py + ph);
        ctx.stroke();
      }
      const runW = step * (r.end - r.start + 1);
      ctx.fillText(runW >= font * 6 ? `Season ${r.season ?? "?"}` : `S${r.season ?? "?"}`, x0 + 6, py - font * 0.35);
    });
    ctx.font = `500 ${font}px ${MONO}`;
  }
  const dotR = Math.max(Math.min(6, step * 0.4), Math.min(wide ? 11 : 13, step * 0.3));
  const barW = Math.max(4, Math.min(10, dotR * 0.8));
  const pts = films.flatMap((f, i) => (f.metrics_full[metric] ? [{ i, v: f.metrics_full[metric] as MetricValue }] : []));
  const colorOf = (i: number) => (slot[i] == null ? t.faint : (colors[slot[i] as number] as string));
  ctx.strokeStyle = t.faint;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, k) => (k ? ctx.lineTo(xi(p.i), yy(p.v.value)) : ctx.moveTo(xi(p.i), yy(p.v.value))));
  ctx.stroke();
  ctx.lineCap = "round";
  for (const { i, v } of pts) {
    if (v.p10 == null || v.p90 == null) continue;
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = colorOf(i);
    ctx.lineWidth = barW;
    ctx.beginPath();
    ctx.moveTo(xi(i), yy(v.p10));
    ctx.lineTo(xi(i), yy(v.p90));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "butt";
  for (const { i, v } of pts) {
    ctx.beginPath();
    ctx.arc(xi(i), yy(v.value), dotR, 0, Math.PI * 2);
    ctx.fillStyle = colorOf(i);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = t.bg;
    ctx.stroke();
  }
  ctx.font = `500 ${font}px ${MONO}`;
  ctx.fillStyle = t.muted;
  ctx.textAlign = "center";
  for (const l of axisLabels(films, pw, font * 3.2)) {
    ctx.font = `${l.major ? 700 : 500} ${font}px ${MONO}`;
    ctx.fillStyle = l.major ? t.ink : t.muted;
    ctx.fillText(l.text, xi(l.index), py + ph + font * 1.7);
  }
  ctx.textAlign = "left";
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, `each dot: one ${noun}, on the measure's own scale`);
}

/** The median of the chosen measure in a season on the measure's shared range, as 0..1 (clamped). */
export function seasonPosition(def: Pick<MetricDef, "range">, v: number): number {
  const [a, b] = def.range;
  return b === a ? 0 : Math.min(1, Math.max(0, (v - a) / (b - a)));
}

/** One row per season: its episodes' color bands, the merged palette and the season's median of the
 * chosen measure as a dot on the measure's range (the same scale in every row). */
export async function drawSeasonsCard(canvas: HTMLCanvasElement, name: string, seasons: Season[], def: MetricDef | undefined, metric: string, o: DrawOptions) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  const mname = def?.name ?? metric.replace(/_/g, " ");
  const unit = def ? unitLabel(def) : "";
  const eps = seasons.reduce((a, s) => a + s.count, 0);
  let y = heading(ctx, t, "season by season", name, `${mname}${unit ? `, ${unit}` : ""} · ${seasons.length} seasons, ${eps} episodes`, pad, pad, w, wide ? 50 : story ? 68 : 60) + 22;
  const accent = slotColors(o)[0] as string;
  y = drawLegend(
    ctx,
    t,
    [
      { label: "each band: one episode", color: t.muted, kind: "band" },
      { label: `season median of ${mname.toLowerCase()}`, color: accent, kind: "dot" },
    ],
    pad,
    y + 22,
    w,
    wide ? 19 : 22,
  ) + 4;
  const range: [number, number] = def?.range ?? [0, 100];
  const labelW = Math.min(w * 0.2, 190);
  const gap = wide ? 36 : 24;
  const rest = w - labelW - gap * 2;
  const bandsW = rest * (wide ? 0.42 : 0.44);
  const scaleX = pad + labelW + gap + bandsW + gap;
  const scaleW = pad + w - scaleX;
  const axisFont = wide ? 16 : 18;
  // The shared scale's ends, once, above the rows.
  ctx.font = `500 ${axisFont}px ${MONO}`;
  ctx.fillStyle = t.faint;
  ctx.textAlign = "left";
  ctx.fillText(metricValue(def, range[0]).replace(/\.0(%?)$/, "$1"), scaleX, y + axisFont);
  ctx.textAlign = "right";
  ctx.fillText(metricValue(def, range[1]).replace(/\.0(%?)$/, "$1"), scaleX + scaleW, y + axisFont);
  ctx.textAlign = "left";
  y += axisFont * 1.6;
  const { shown, rowH } = measureRows(seasons.length, footerTop - y - 4, 1, 76, story ? 460 : wide ? 260 : 380);
  // Few seasons: the rows grow with their height, and the block is centered in what is left.
  const grow = Math.max(1, Math.min(2.2, rowH / 190));
  const offset = Math.max(0, (footerTop - y - 4 - rowH * shown) / 2);
  y += offset;
  seasons.slice(0, shown).forEach((s, i) => {
    const ry = y + i * rowH;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad, ry);
    ctx.lineTo(pad + w, ry);
    ctx.stroke();
    const nf = Math.max(18, Math.min((wide ? 24 : 28) * grow, rowH * 0.28));
    ctx.font = `700 ${nf}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(`Season ${s.season}`, pad, ry + rowH * 0.42);
    ctx.font = `500 ${nf * 0.7}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(`${s.count} episode${s.count === 1 ? "" : "s"}`, pad, ry + rowH * 0.42 + nf * 0.95);
    // The bands: one thin strip per analyzed episode, stacked.
    const bx = pad + labelW + gap;
    const chipS = Math.min(rowH * 0.26, 26 * grow);
    const bandBlock = rowH * 0.5;
    const top = ry + rowH * 0.14;
    const n = s.strips.length;
    const bh = n ? Math.max(2, Math.min(14 * grow * 1.4, bandBlock / n)) : 0;
    const blockH = bh * n;
    ctx.save();
    roundRect(ctx, bx, top, bandsW, Math.max(1, blockH), Math.min(6, bh));
    ctx.clip();
    ctx.fillStyle = t.line;
    ctx.fillRect(bx, top, bandsW, Math.max(1, blockH));
    s.strips.forEach((st, k) => {
      const cells = st.filter((c): c is string => !!c);
      cells.forEach((c, j) => {
        ctx.fillStyle = c;
        ctx.fillRect(bx + (j * bandsW) / cells.length, top + k * bh, bandsW / cells.length + 0.8, bh);
      });
    });
    ctx.restore();
    if (n === 0) {
      ctx.font = `500 ${nf * 0.7}px ${FONT}`;
      ctx.fillStyle = t.faint;
      ctx.fillText("waiting for analysis", bx, top + nf);
    }
    chips(ctx, s.palette, 6, bx, top + Math.max(blockH, nf) + rowH * 0.06, chipS, 6);
    // The dot on the shared scale, with the value printed above it.
    const cy = ry + rowH * 0.58;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 6 * Math.min(grow, 1.6);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(scaleX, cy);
    ctx.lineTo(scaleX + scaleW, cy);
    ctx.stroke();
    ctx.lineCap = "butt";
    const v = s.metrics[metric];
    if (v != null) {
      const dx = scaleX + seasonPosition({ range }, v) * scaleW;
      const r = Math.max(9, Math.min(15 * grow, rowH * 0.14));
      ctx.beginPath();
      ctx.arc(dx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = t.bg;
      ctx.stroke();
      const text = `${metricValue(def, v)}${def?.unit === "%" ? "" : unit ? ` ${unit}` : ""}`;
      ctx.font = `700 ${nf * 0.95}px ${FONT}`;
      ctx.fillStyle = t.ink;
      const tw = ctx.measureText(text).width;
      ctx.textAlign = "left";
      ctx.fillText(text, Math.min(scaleX + scaleW - tw, Math.max(scaleX, dx - tw / 2)), cy - r - 8);
    } else {
      ctx.font = `500 ${nf * 0.7}px ${FONT}`;
      ctx.fillStyle = t.faint;
      ctx.fillText("not measured", scaleX, cy - 12);
    }
  });
  if (seasons.length > shown) {
    ctx.font = `500 ${wide ? 18 : 20}px ${FONT}`;
    ctx.fillStyle = t.faint;
    ctx.fillText(`+ ${seasons.length - shown} more seasons on the series page`, pad, footerTop + 6);
  }
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "medians on the measure's own scale");
}

// ---------------------------------------------------------------------------------------------
// Library

/** The size of the library and a few records: the darkest film, the fastest cutting, and so on. */
export async function drawLibraryCard(canvas: HTMLCanvasElement, counts: LibraryCounts, records: Superlative[], o: DrawOptions) {
  const { ctx, t, wide, story, pad, w, footerY, footerTop } = layout(canvas, o);
  let y = heading(ctx, t, "my library", "My library in numbers", "", pad, pad, w, wide ? 54 : story ? 72 : 64) + 22;
  const tiles: { big: string; label: string }[] = [{ big: counts.films.toLocaleString("en"), label: counts.films === 1 ? "film" : "films" }];
  if (counts.shows > 0) tiles.push({ big: counts.shows.toLocaleString("en"), label: counts.shows === 1 ? "series" : "series" });
  tiles.push({ big: counts.hours >= 10 ? Math.round(counts.hours).toLocaleString("en") : counts.hours.toFixed(1), label: "hours of film" });
  const th = wide ? 130 : story ? 190 : 160;
  const gap = 18;
  const tw = (w - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach((tile, i) => {
    const tx = pad + i * (tw + gap);
    ctx.fillStyle = t.line;
    roundRect(ctx, tx, y, tw, th, 20);
    ctx.fill();
    const big = Math.min(th * 0.5, tw * 0.3);
    ctx.font = `800 ${big}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.textAlign = "left";
    ctx.fillText(tile.big, tx + 26, y + 22 + big * 0.95);
    ctx.font = `500 ${wide ? 20 : 24}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(tile.label, tx + 26, y + th - 24);
  });
  y += th + 34;
  const columns = wide ? 2 : 1;
  const colGap = 56;
  const cw = (w - colGap * (columns - 1)) / columns;
  const perCol = Math.max(1, Math.ceil(records.length / columns));
  const rowH = Math.min(story ? 150 : 128, (footerTop - y) / perCol);
  records.forEach((r, i) => {
    const rx = pad + Math.floor(i / perCol) * (cw + colGap);
    const ry = y + (i % perCol) * rowH;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + cw, ry);
    ctx.stroke();
    const ls = Math.max(15, Math.min(21, rowH * 0.17));
    const sw = Math.min(rowH * 0.3, 30);
    const swW = sw * 4 + 6 * 3;
    ctx.textAlign = "left";
    ctx.font = `600 ${ls}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(r.label.toUpperCase(), rx, ry + ls * 1.8);
    const ts = Math.max(20, Math.min(story ? 38 : 34, rowH * 0.28));
    ctx.font = `700 ${ts}px ${FONT}`;
    ctx.fillStyle = t.ink;
    const textW = cw - swW - 24;
    ctx.fillText(wrap(ctx, r.title, textW, 1)[0] ?? "", rx, ry + ls * 1.8 + ts * 1.15);
    ctx.font = `500 ${ls * 1.1}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText([r.value, r.year].filter(Boolean).join("  ·  "), rx, ry + ls * 1.8 + ts * 1.15 + ls * 1.5);
    cardSwatches(r.palette, 4).forEach((s, k) => {
      ctx.fillStyle = s.hex;
      roundRect(ctx, rx + cw - swW + k * (sw + 6), ry + rowH / 2 - sw / 2 + 4, sw, sw, sw * 0.22);
      ctx.fill();
    });
  });
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "computed from your library, on your computer");
}
