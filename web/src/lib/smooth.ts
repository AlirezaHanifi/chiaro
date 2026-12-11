/** Smoothing helpers for per-bin series. Missing bins (fully excluded slices) are `null`. */

/**
 * Centered rolling mean over a window of `frac` of the series (about 2 to 3% of the runtime).
 * Null bins stay null, so excluded stretches remain gaps, and they are skipped inside a window
 * rather than counted as zero.
 */
export function smoothSeries(values: (number | null)[], frac = 0.025): (number | null)[] {
  const n = values.length;
  if (n < 3) return values.slice();
  const w = Math.max(3, Math.round(n * frac));
  const half = Math.floor(w / 2);
  return values.map((v, i) => {
    if (v == null || !Number.isFinite(v)) return null;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      const u = values[j];
      if (u != null && Number.isFinite(u)) {
        sum += u;
        count++;
      }
    }
    return count ? sum / count : null;
  });
}

/** The value at a share of the runtime (0 to 1), or null. */
export function sampleAt(values: (number | null)[], frac: number): number | null {
  if (!values.length) return null;
  const i = Math.min(values.length - 1, Math.max(0, Math.floor(frac * values.length)));
  return values[i] ?? null;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Median across films at each of `points` shares of runtime (films may have different bin counts). */
export function medianSeries(all: (number | null)[][], points = 120): (number | null)[] {
  return Array.from({ length: points }, (_, i) => {
    const f = (i + 0.5) / points;
    const xs = all.map((s) => sampleAt(s, f)).filter((v): v is number => v != null && Number.isFinite(v));
    return xs.length ? median(xs) : null;
  });
}
