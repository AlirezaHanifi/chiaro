/** Shot pacing from detected cuts, and the plain-language sentences that describe it. */
import type { Mood } from "../api";
import { clock } from "./format";

/** Standard normal CDF (Abramowitz and Stegun 7.1.26 for erf). */
function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/**
 * Cuts per minute at `points` evenly spaced times across [0, end], each cut spread with a Gaussian
 * (the window is about 4 standard deviations wide). Near the ends the kernel is renormalized for the
 * part that falls inside the film, so the edges do not read as artificially slow.
 */
export function cutRate(cuts: number[], end: number, points = 240, windowS = 90): number[] {
  if (!(end > 0) || points < 1) return [];
  const sigma = windowS / 4;
  const inside = cuts.filter((c) => c >= 0 && c < end);
  const norm = 1 / (sigma * Math.sqrt(2 * Math.PI));
  return Array.from({ length: points }, (_, i) => {
    const t = ((i + 0.5) / points) * end;
    let sum = 0;
    for (const c of inside) {
      const d = (c - t) / sigma;
      if (d > -5 && d < 5) sum += Math.exp(-0.5 * d * d) * norm;
    }
    const mass = normCdf((end - t) / sigma) - normCdf((0 - t) / sigma);
    return (sum / Math.max(mass, 1e-6)) * 60;
  });
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Index of the strongest mood in a bin, or -1 where the bin is excluded (all zero). */
export function leadMood(moods: Pick<Mood, "series">[], bin: number): number {
  let best = -1;
  let bestV = 0;
  moods.forEach((m, i) => {
    const v = m.series[bin] ?? 0;
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  });
  return best;
}

/** The mood with the most weight over a range of bins (inclusive start, exclusive end), or -1. */
export function dominantMood(moods: Pick<Mood, "series">[], from: number, to: number): number {
  let best = -1;
  let bestV = 0;
  moods.forEach((m, i) => {
    let s = 0;
    for (let b = from; b < to; b++) s += m.series[b] ?? 0;
    if (s > bestV) {
      bestV = s;
      best = i;
    }
  });
  return best;
}

/** "twice" or "2.6 times", for a ratio of at least 1.5 against the usual pace. */
function timesText(r: number): string {
  if (r >= 1.75 && r < 2.25) return "twice";
  return `${r.toFixed(1).replace(/\.0$/, "")} times`;
}

function rateText(rate: number): string {
  return `${rate >= 10 ? Math.round(rate) : rate.toFixed(1).replace(/\.0$/, "")} cuts a minute`;
}

export interface PacingInput {
  cuts: number[] | null | undefined;
  duration: number | null | undefined;
  /** Where the end credits begin; pacing is judged before it. */
  creditsStart?: number | null;
  moods: Mood[];
  /** True once the deep analysis (which finds cuts) has run. */
  deep: boolean;
}

export const MIN_CUTS = 20;
export const MIN_RUNTIME_S = 600;

function moodAt(moods: Mood[], t: number, duration: number): string | null {
  const bins = moods[0]?.series.length ?? 0;
  if (!bins || !(duration > 0)) return null;
  const i = leadMood(moods, Math.min(bins - 1, Math.floor((t / duration) * bins)));
  return i < 0 ? null : (moods[i]?.name ?? null);
}

/** The opening and closing moods, over the first and last 8% of the measured bins. */
export function openCloseSentence(moods: Mood[]): string | null {
  const bins = moods[0]?.series.length ?? 0;
  if (moods.length < 2 || bins < 10) return null;
  const active: number[] = [];
  for (let b = 0; b < bins; b++) if (moods.some((m) => (m.series[b] ?? 0) > 0)) active.push(b);
  if (active.length < 10) return null;
  const k = Math.max(2, Math.round(active.length * 0.08));
  const first = active[0] as number;
  const last = active[active.length - 1] as number;
  const open = dominantMood(moods, first, (active[k - 1] as number) + 1);
  const close = dominantMood(moods, active[active.length - k] as number, last + 1);
  if (open < 0 || close < 0) return null;
  if (open === close) return `Opens and ends in ${moods[open]?.name}.`;
  return `Opens in ${moods[open]?.name}, ends in ${moods[close]?.name}.`;
}

/** Two to four sentences about pacing and mood. Each claim comes straight from the numbers. */
export function pacingSentences(inp: PacingInput): string[] {
  const out: string[] = [];
  const duration = inp.duration ?? 0;
  const end = inp.creditsStart && inp.creditsStart > MIN_RUNTIME_S / 2 ? Math.min(inp.creditsStart, duration) : duration;
  const mood = openCloseSentence(inp.moods);

  if (!inp.deep) {
    out.push("Shot pacing appears after the deep analysis.");
  } else if (inp.cuts && inp.cuts.length >= MIN_CUTS && end >= MIN_RUNTIME_S) {
    const rate = cutRate(inp.cuts, end, 240);
    const med = median(rate);
    const lo = Math.floor(rate.length * 0.03);
    const hi = Math.ceil(rate.length * 0.97);
    let iMax = lo;
    let iMin = lo;
    for (let i = lo; i < hi; i++) {
      if ((rate[i] as number) > (rate[iMax] as number)) iMax = i;
      if ((rate[i] as number) < (rate[iMin] as number)) iMin = i;
    }
    const at = (i: number) => ((i + 0.5) / rate.length) * end;
    const fast = rate[iMax] as number;
    const slow = rate[iMin] as number;
    if (med > 0 && fast >= med * 1.3) {
      const m = moodAt(inp.moods, at(iMax), duration);
      out.push(
        `Cutting is quickest around ${clock(at(iMax))} (about ${rateText(fast)}, ${
          fast / med >= 1.5 ? `${timesText(fast / med)} the film's usual pace` : "above the film's usual pace"
        })${m ? `, in a ${m} stretch` : ""}.`,
      );
    }
    if (med > 0 && slow <= med * 0.75 && slow >= 0.2) {
      out.push(`It slows down most around ${clock(at(iMin))}: shots there last about ${Math.round(60 / slow)} s.`);
    }
    if (out.length === 0) out.push("Shot length stays steady through the film.");
  }
  if (mood) out.push(mood);
  return out;
}

export interface ShotStats {
  /** Number of shots (cuts plus one). */
  shots: number;
  /** Median shot length in seconds, measured up to the end of the film (credits excluded). */
  medianLength: number;
}

/** Shot count and median shot length from the detected cuts. `end` is where the measured film
 * stops (the start of the credits, else the runtime). Null with no cuts. */
export function shotStats(cuts: number[] | null | undefined, end: number): ShotStats | null {
  if (!cuts || cuts.length === 0 || !(end > 0)) return null;
  const inside = cuts.filter((c) => c > 0 && c < end).sort((a, b) => a - b);
  if (inside.length === 0) return null;
  const edges = [0, ...inside, end];
  const lengths = edges.slice(1).map((e, i) => e - (edges[i] as number));
  return { shots: lengths.length, medianLength: median(lengths) };
}
