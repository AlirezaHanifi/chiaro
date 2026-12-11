/** The color that stands for a mood in tracks and sparklines: its most characteristic swatch, not
 * its largest one (which in a dark film is nearly always charcoal or black). */

interface Swatchish {
  hex: string;
  share: number;
}

function lin(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** OKLab lightness and chroma of a #rrggbb color. */
export function hexLC(hex: string): { L: number; C: number } {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B) };
}

/** Prefer a swatch with real chroma and some light, weighted by how much of the mood it covers;
 * a mood of pure greys gets its middle grey. */
export function characteristicHex(palette: Swatchish[], fallback = "var(--ink-3)"): string {
  if (palette.length === 0) return fallback;
  let best: Swatchish | null = null;
  let bestScore = 0;
  for (const s of palette) {
    const { L, C } = hexLC(s.hex);
    if (s.share < 0.05 || L < 0.22) continue;
    const score = C * Math.sqrt(s.share);
    if (C >= 0.025 && score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  if (best) return best.hex;
  const byL = [...palette].sort((a, b) => hexLC(a.hex).L - hexLC(b.hex).L);
  return (byL[Math.floor(byL.length / 2)] ?? palette[0]!).hex;
}
