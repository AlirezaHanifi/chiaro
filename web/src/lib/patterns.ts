/** The pure parts of the Patterns view: which x to start on, one dot per show, color categories,
 * the fit line and the sentence that reads it. Measure names and units come from /api/metrics; the
 * words for the two ends of a measure ("darker", "brighter") are wording only. */
import type { MetricDef, TrendPoint, Trends } from "../api";
import { assignSlots, SCATTER_SLOTS } from "./color";
import { extent, niceDomain } from "./scale";

export type ColorBy = "none" | "show" | "director" | "decade";
export const COLOR_BYS: { key: ColorBy; label: string }[] = [
  { key: "none", label: "None" },
  { key: "show", label: "Show" },
  { key: "director", label: "Director" },
  { key: "decade", label: "Decade" },
];

/** Years the titles must span before release year makes a useful x. */
export const MIN_YEAR_SPAN = 5;
/** A fit line is drawn, and a link claimed, only from this many dots and this strong a correlation. */
export const MIN_FIT_N = 5;
export const MIN_FIT_R = 0.3;
/** Fewer dots than this and the view explains instead of plotting. */
export const MIN_POINTS = 3;

export function yearSpan(years: (number | null | undefined)[]): number {
  const ys = years.filter((y): y is number => y != null);
  return ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
}

/** The x to open on: release year when the titles span at least five years, otherwise a measure
 * that is still telling for a single season (shot length, then cutting rate, then the first one
 * that isn't y). Returns "year" or a measure key. */
export function pickDefaultX(years: (number | null | undefined)[], metricKeys: string[], y: string): string {
  if (yearSpan(years) >= MIN_YEAR_SPAN) return "year";
  const others = metricKeys.filter((k) => k !== y);
  for (const k of ["shot_length", "cut_rate"]) if (others.includes(k)) return k;
  return others[0] ?? "year";
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** One dot on the chart: a title, an episode, or a whole show. */
export interface Dot {
  key: string;
  /** A film id to open, or the first episode's id for a show. */
  id: number;
  title: string;
  episodeTitle: string | null;
  year: number | null;
  value: number;
  x: number;
  show: string | null;
  groupId: number | null;
  directors: string[];
  /** Episodes behind the dot (1 for a title or a single episode). */
  n: number;
  /** True when the dot stands for a whole show. */
  isShow: boolean;
}

export function toDot(p: TrendPoint): Dot {
  return { key: `f${p.id}`, id: p.id, title: p.title, episodeTitle: p.episode_title, year: p.year, value: p.value, x: p.x, show: p.show, groupId: p.group_id, directors: p.directors, n: 1, isShow: false };
}

/** Where a dot opens: its show for a show dot, otherwise the film. */
export function dotHref(d: Dot): string {
  return d.isShow && d.groupId != null ? `/groups/${d.groupId}` : `/films/${d.id}`;
}

/** Directors of a set of episodes, most frequent first. */
function topDirectors(ps: TrendPoint[]): string[] {
  const c = new Map<string, number>();
  for (const p of ps) for (const d of p.directors) c.set(d, (c.get(d) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([d]) => d);
}

/** One dot per show: the median of its episodes' value and x, labeled with the show. Titles that
 * aren't part of a show stay as they are. Order follows the first appearance of each show. */
export function aggregateShows(points: TrendPoint[]): Dot[] {
  const out: (Dot | string)[] = [];
  const byShow = new Map<string, TrendPoint[]>();
  for (const p of points) {
    if (p.show == null) {
      out.push(toDot(p));
      continue;
    }
    const k = p.group_id != null ? `g${p.group_id}` : `s:${p.show}`;
    const list = byShow.get(k);
    if (list) list.push(p);
    else {
      byShow.set(k, [p]);
      out.push(k);
    }
  }
  return out.map((o) => {
    if (typeof o !== "string") return o;
    const ps = byShow.get(o) as TrendPoint[];
    const years = ps.map((p) => p.year).filter((y): y is number => y != null);
    const first = ps[0] as TrendPoint;
    return {
      key: o,
      id: first.id,
      title: first.show as string,
      episodeTitle: null,
      year: years.length ? Math.round(median(years)) : null,
      value: median(ps.map((p) => p.value)),
      x: median(ps.map((p) => p.x)),
      show: first.show,
      groupId: first.group_id,
      directors: topDirectors(ps),
      n: ps.length,
      isShow: true,
    };
  });
}

/** The dots to plot: every title, or one per show. */
export function dotsOf(points: TrendPoint[], perShow: boolean): Dot[] {
  return perShow ? aggregateShows(points) : points.map(toDot);
}

export interface Fit {
  n: number;
  r: number;
  slope: number;
  intercept: number;
}

/** Least-squares line of y on x with Pearson's r; null when there are fewer than two dots or x or
 * y doesn't vary. */
export function linearFit(xs: number[], ys: number[]): Fit | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] as number) - mx;
    const dy = (ys[i] as number) - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  const slope = sxy / sxx;
  return { n, r: sxy / Math.sqrt(sxx * syy), slope, intercept: my - slope * mx };
}

/** The fit for what is plotted: the server's for every title, recomputed over the dots for shows. */
export function fitFor(data: Pick<Trends, "fit">, dots: Dot[], perShow: boolean): Fit | null {
  return perShow ? linearFit(dots.map((d) => d.x), dots.map((d) => d.value)) : data.fit;
}

/** Is the line worth drawing, and the link worth claiming? */
export const isClear = (fit: Fit | null): boolean => !!fit && fit.n >= MIN_FIT_N && Math.abs(fit.r) >= MIN_FIT_R;

// ---------------------------------------------------------------------------------------------
// Colors

export const DECADE_TEXT = (year: number) => `${Math.floor(year / 10) * 10}s`;

/** The category a dot is colored by; null when it has none (which folds into "other"). */
export function categoryOf(d: Dot, by: ColorBy): string | null {
  if (by === "show") return d.show;
  if (by === "director") return d.directors[0] ?? null;
  if (by === "decade") return d.year != null ? DECADE_TEXT(d.year) : null;
  return null;
}

/** A color slot per dot (the three most frequent categories get one; null is "other"), and the
 * names in slot order. A show dot counts once per episode it stands for. */
export function categorize(dots: Dot[], by: ColorBy): { slot: (number | null)[]; names: string[] } {
  if (by === "none") return { slot: dots.map(() => null), names: [] };
  const cats = dots.map((d) => categoryOf(d, by));
  const weighted = cats.flatMap((c, i) => Array.from({ length: dots[i]!.n }, () => c));
  const slots = assignSlots(weighted, SCATTER_SLOTS);
  const names: string[] = [];
  for (const [name, i] of slots) names[i] = name;
  return { slot: cats.map((c) => (c != null && slots.has(c) ? (slots.get(c) as number) : null)), names };
}

// ---------------------------------------------------------------------------------------------
// Words

/** Phrases that follow "be": [lower end, higher end]. Wording only; units and definitions come from
 * the metric registry. */
const ENDS: Record<string, [string, string]> = {
  brightness: ["darker", "brighter"],
  contrast: ["flatter", "higher in contrast"],
  dynamic_range: ["narrower in tonal range", "wider in tonal range"],
  shadows: ["lighter on shadows", "heavier on shadows"],
  highlights: ["lighter on highlights", "heavier on highlights"],
  colorfulness: ["more muted", "more colorful"],
  saturation: ["less saturated", "more saturated"],
  warmth: ["cooler", "warmer"],
  tint: ["greener", "more magenta"],
  teal_orange: ["less teal and orange", "more teal and orange"],
  palette_diversity: ["less varied in color", "more varied in color"],
  cut_rate: ["slower-cut", "faster-cut"],
  shot_length: ["made of shorter shots", "made of longer shots"],
};

/** The words for the low and high end of a measure. */
export function endsOf(key: string, def: Pick<MetricDef, "name"> | undefined): [string, string] {
  const known = ENDS[key];
  if (known) return known;
  const name = (def?.name ?? key.replace(/_/g, " ")).toLowerCase();
  return [`low in ${name}`, `high in ${name}`];
}

const lc = (s: string) => s.toLowerCase();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nameOf = (key: string, def: Pick<MetricDef, "name"> | undefined) => lc(def?.name ?? key.replace(/_/g, " "));

/** A correlation with a true minus sign and two decimals: "−0.62", "0.08". */
export const rText = (r: number) => (r < 0 ? "−" : "") + Math.abs(r).toFixed(2);

/** The one plain-words sentence above the chart, from the fit. Empty when there is no fit.
 * `x` is "year" or the x measure's key; `unit` is what the dots are ("titles" or "shows"). */
export function fitSentence(o: {
  y: string;
  yDef: Pick<MetricDef, "name"> | undefined;
  x: string;
  xDef: Pick<MetricDef, "name"> | undefined;
  fit: Fit | null;
  unit?: string;
}): string {
  const { fit } = o;
  const unit = o.unit ?? "titles";
  if (!fit) return "";
  const yName = nameOf(o.y, o.yDef);
  if (fit.n < MIN_FIT_N) return `Only ${fit.n} ${unit} here, too few to say whether ${yName} follows ${o.x === "year" ? "release year" : nameOf(o.x, o.xDef)}.`;
  if (!isClear(fit)) {
    return o.x === "year"
      ? `No clear change in ${yName} over the years (r = ${rText(fit.r)}).`
      : `No clear link between ${nameOf(o.x, o.xDef)} and ${yName} (r = ${rText(fit.r)}).`;
  }
  const tail = `(r = ${rText(fit.r)} over ${fit.n} ${unit}).`;
  const yWord = endsOf(o.y, o.yDef)[1];
  if (o.x === "year") {
    // Describe the higher end of y, and which way time points for it.
    const [lo, hi] = endsOf(o.y, o.yDef);
    return `${cap(unit)} from later years tend to be ${fit.slope > 0 ? hi : lo} ${tail}`;
  }
  // The higher end of y goes with the higher end of x when r > 0, the lower end when r < 0.
  const [xLo, xHi] = endsOf(o.x, o.xDef);
  const xWord = fit.r > 0 ? xHi : xLo;
  const subject = /\s/.test(xWord) ? `${cap(unit)} that are ${xWord}` : `${cap(xWord)} ${unit}`;
  return `${subject} tend to be ${yWord} ${tail}`;
}

// ---------------------------------------------------------------------------------------------
// Labels

/** Which labels fit without touching each other or leaving the plot: greedy, in the order given
 * (so the caller puts the ones that matter first). Returns indexes of the items to label. */
export function pickLabels(items: { x: number; y: number; text: string }[], w: number, h: number, charW = 6, lineH = 13, dotR = 6): number[] {
  const boxes: [number, number, number, number][] = [];
  const out: number[] = [];
  items.forEach((it, i) => {
    const bw = it.text.length * charW;
    const flip = it.x + dotR + 4 + bw > w;
    const bx = flip ? it.x - dotR - 4 - bw : it.x + dotR + 4;
    const by = it.y - lineH / 2;
    if (bx < 0 || by < 0 || by + lineH > h) return;
    const hits = boxes.some((b) => bx < b[0] + b[2] && b[0] < bx + bw && by < b[1] + b[3] && b[1] < by + lineH);
    if (hits) return;
    boxes.push([bx, by, bw, lineH]);
    out.push(i);
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Axes

/** Whole years to label, in steps of 1, 2, 5, 10, 20 or 50 so there are at most `max`. */
export function yearTicks(lo: number, hi: number, max = 8): number[] {
  const step = [1, 2, 5, 10, 20, 50].find((s) => Math.floor(hi / s) - Math.ceil(lo / s) + 1 <= max) ?? 50;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
  return out;
}

/** The x and y domains for the dots. Release year is drawn at the middle of its year, and over a
 * long span the domain is whole decades so the decade bands line up. */
export function plotDomains(
  dots: { x: number; value: number }[],
  o: { xIsYear: boolean; ySigned: boolean; xSigned: boolean },
): { x: [number, number]; y: [number, number] } {
  const xe = extent(dots.map((d) => d.x)) ?? [0, 1];
  const ye = extent(dots.map((d) => d.value)) ?? [0, 1];
  let x: [number, number];
  if (o.xIsYear) x = xe[1] - xe[0] >= 15 ? [Math.floor(xe[0] / 10) * 10, Math.ceil((xe[1] + 1) / 10) * 10] : [xe[0] - 1, xe[1] + 2];
  else {
    const pad = (xe[1] - xe[0]) * 0.04 || Math.abs(xe[0]) * 0.05 || 1;
    x = niceDomain(o.xSigned ? Math.min(0, xe[0] - pad) : xe[0] - pad, xe[1] + pad, 5);
  }
  const y = niceDomain(o.ySigned ? Math.min(0, ye[0]) : ye[0], ye[1], 5);
  return { x, y };
}

/** Where a fit line starts and ends: across the dots, in data units. */
export function fitSegment(fit: Fit, xs: number[]): [[number, number], [number, number]] | null {
  const e = extent(xs);
  if (!e || e[0] === e[1]) return null;
  return [
    [e[0], fit.slope * e[0] + fit.intercept],
    [e[1], fit.slope * e[1] + fit.intercept],
  ];
}
