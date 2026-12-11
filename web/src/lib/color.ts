// Small color helpers for drawing film colors next to UI text.

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = Number.parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Text color that reads on top of a film color. */
export function inkOn(hex: string): string {
  return luminance(hex) > 0.36 ? "#0b0b0b" : "#ffffff";
}

/**
 * Categorical slots (validated with the dataviz validator, see docs/DESIGN.md). Scatter-type views
 * use only the first three; anything beyond folds into "Other" (neutral).
 */
export const SERIES_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const SCATTER_SLOTS = 3;

export function seriesVar(slot: number): string {
  return `var(--series-${slot + 1})`;
}

/** Assign fixed slots to the most frequent categories; the rest share "Other". */
export function assignSlots(values: (string | null)[], slots: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const out = new Map<string, number>();
  ranked.slice(0, slots).forEach(([k], i) => out.set(k, i));
  return out;
}
