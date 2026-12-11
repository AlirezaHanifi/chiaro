export type Scale = ((v: number) => number) & { domain: [number, number]; range: [number, number] };

export function linear(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const f = ((v: number) => r0 + (v - d0) * k) as Scale;
  f.domain = domain;
  f.range = range;
  return f;
}

/** "Nice" tick values covering [lo, hi], about `count` of them. */
export function ticks(lo: number, hi: number, count = 5): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  if (lo === hi) return [lo];
  const span = Math.abs(hi - lo);
  const raw = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count * 1.5) ?? 10 * mag;
  const start = Math.ceil(Math.min(lo, hi) / step) * step;
  const out: number[] = [];
  for (let v = start; v <= Math.max(lo, hi) + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

/** Extend [lo, hi] outward to tick-friendly bounds. */
export function niceDomain(lo: number, hi: number, count = 5): [number, number] {
  // A flat range gets one unit of room; a flat zero stays non-negative (most measures cannot go below 0).
  if (lo === hi) return lo === 0 ? [0, 1] : [lo - 1, hi + 1];
  const t = ticks(lo, hi, count);
  const step = t.length > 1 ? (t[1] as number) - (t[0] as number) : Math.abs(hi - lo);
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
}

export function extent(values: Iterable<number | null | undefined>): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v == null || !Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo <= hi ? [lo, hi] : null;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Index of the nearest value in a sorted array. */
export function nearestIndex(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] as number) < v) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs((sorted[lo - 1] as number) - v) <= Math.abs((sorted[lo] as number) - v)) return lo - 1;
  return lo;
}
