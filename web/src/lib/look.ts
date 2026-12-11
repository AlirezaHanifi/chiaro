/** Pure helpers behind the share cards: hue colors and names, the "personality" of a film's look,
 * trait meters and time ticks. No canvas here, so all of it is unit tested (look.test.ts). */

// ---------------------------------------------------------------------------------------------
// Hue

/** Same 12 sectors as the color vocabulary and components/HueRing.tsx (30° each, the first
 * starts at 10° OKLCh hue). */
export const HUE_SECTORS = ["red", "orange", "amber", "yellow", "green", "teal", "cyan", "azure", "blue", "violet", "magenta", "rose"];

export function hueSector(deg: number): number {
  return Math.floor(((((deg - 10) % 360) + 360) % 360) / 30);
}

export function hueName(deg: number): string {
  return HUE_SECTORS[hueSector(deg)] ?? "red";
}

const toHex = (v: number) =>
  Math.round(Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)) * 255)
    .toString(16)
    .padStart(2, "0");

function oklabToLinear(L: number, C: number, hDeg: number): [number, number, number] {
  const a = C * Math.cos((hDeg * Math.PI) / 180);
  const b = C * Math.sin((hDeg * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** OKLCh (L 0–1, C ~0–0.37, hue in degrees) to #rrggbb. Out-of-gamut colors keep their hue and
 * lose chroma, instead of clipping to a different color. */
export function oklchToHex(L: number, C: number, hDeg: number): string {
  const inGamut = (rgb: number[]) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);
  let rgb = oklabToLinear(L, C, hDeg);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinear(L, mid, hDeg))) lo = mid;
      else hi = mid;
    }
    rgb = oklabToLinear(L, lo, hDeg);
  }
  return `#${rgb.map(toHex).join("")}`;
}

export interface HueShare {
  name: string;
  /** Share of the film's chroma, 0–1. */
  share: number;
  /** Center of the sector in OKLCh degrees. */
  deg: number;
}

/** The 36-bin hue histogram folded into the 12 named sectors, biggest first. */
export function hueSectors(hue: number[]): HueShare[] {
  const total = hue.reduce((a, v) => a + Math.max(0, v), 0);
  if (!hue.length || total <= 1e-9) return [];
  const sum = new Array<number>(12).fill(0);
  hue.forEach((v, i) => {
    const s = hueSector(((i + 0.5) * 360) / hue.length);
    sum[s] = (sum[s] ?? 0) + Math.max(0, v);
  });
  return sum
    .map((v, i) => ({ name: HUE_SECTORS[i] ?? "red", share: v / total, deg: 10 + 30 * i + 15 }))
    .sort((a, b) => b.share - a.share);
}

export interface HueVerdict {
  /** "mostly", "leaning", "a mix of" or "near grey". */
  kicker: string;
  /** "teal", "teal & orange", "grey". */
  word: string;
  /** Leading sector, if the film has any color to speak of. */
  lead: HueShare | null;
}

/** One phrase for the center of the wheel. `saturation` (C×100) guards against naming the hue of
 * a film that is practically black and white. */
export function hueVerdict(hue: number[], saturation?: number | null): HueVerdict {
  const secs = hueSectors(hue);
  const [a, b] = secs;
  if (!a || (saturation != null && saturation < 1.2)) return { kicker: "near", word: "grey", lead: null };
  if (a.share >= 0.4) return { kicker: "mostly", word: a.name, lead: a };
  if (a.share >= 0.25) return { kicker: "leaning", word: a.name, lead: a };
  return { kicker: "a mix of", word: b ? `${a.name} & ${b.name}` : a.name, lead: a };
}

// ---------------------------------------------------------------------------------------------
// Personality

export interface Archetype {
  key: string;
  /** The 2–3 word verdict. */
  name: string;
  /** One line saying why. */
  blurb: string;
}

type M = Record<string, number | null | undefined>;
const has = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

/**
 * A playful verdict for a film's look, from its own measures only (fixed thresholds, never other
 * films). The first rule that matches wins, so the order below is the priority:
 *
 *  1. Near monochrome   saturation < 1.2 C×100 (the same line as the `monochrome` flag)
 *  2. Neon dream        vivid (saturation ≥ 7) and dark (brightness < 45)
 *  3. Firelit           dark and warm: brightness < 33 and warmth ≥ 1.5
 *  4. Night owl         dark: brightness < 30 or shadows ≥ 65 %
 *  5. Sun-drenched      bright and warm: brightness ≥ 55 and warmth ≥ 2.5
 *  6. Ice cold          strong cool cast: warmth ≤ −2.5
 *  7. Cool & clinical   cool and restrained: warmth ≤ −1 and saturation < 3.5
 *  8. Teal & orange     teal_orange ≥ 75 % of chroma and saturation ≥ 2.2. The two hue bands cover
 *                       a third of the circle, so graded footage sits at 50–75 % without trying.
 *  9. Restless editor   cut_rate ≥ 14 cuts/min (a shot under about 4 s)
 * 10. Patient eye       cut_rate ≤ 5 cuts/min (shots of about 12 s and more)
 * 11. Bright & airy     brightness ≥ 60
 * 12. Rich colorist     colorfulness ≥ 45 (Hasler–Süsstrunk: "averagely colorful" and up)
 * 13. Balanced eye      everything else
 *
 * Calibrated on 25 real episodes (December 2026): warmth spans about −2 to +2.5, saturation 2–4,
 * teal & orange 23–88 %, brightness 18–55.
 */
export function archetype(m: M): Archetype {
  const { brightness: br, shadows, saturation: sat, warmth, teal_orange: to, cut_rate: cuts, colorfulness: cf } = m;
  if (has(sat) && sat < 1.2) return { key: "mono", name: "Near monochrome", blurb: "Hardly any color: black, white and the greys between." };
  if (has(sat) && has(br) && sat >= 7 && br < 45) return { key: "neon", name: "Neon dream", blurb: "Vivid color glowing out of the dark." };
  if (has(br) && has(warmth) && br < 33 && warmth >= 1.5) return { key: "firelit", name: "Firelit", blurb: "Dark and warm, as if every scene were lit by a flame." };
  if ((has(br) && br < 30) || (has(shadows) && shadows >= 65)) return { key: "night", name: "Night owl", blurb: has(shadows) ? `${Math.round(shadows)}% of the picture sits in deep shadow.` : "A dark, low-key picture." };
  if (has(br) && has(warmth) && br >= 55 && warmth >= 2.5) return { key: "sun", name: "Sun-drenched", blurb: "Bright, golden and warm." };
  if (has(warmth) && warmth <= -2.5) return { key: "ice", name: "Ice cold", blurb: "A cool, blue leaning cast over everything." };
  if (has(warmth) && has(sat) && warmth <= -1 && sat < 3.5) return { key: "clinical", name: "Cool & clinical", blurb: "Pale, cool and controlled: color kept on a tight leash." };
  if (has(to) && has(sat) && to >= 75 && sat >= 2.2) return { key: "teal-orange", name: "Teal & orange", blurb: `${Math.round(to)}% of its color is the teal and orange pairing.` };
  if (has(cuts) && cuts >= 14) return { key: "restless", name: "Restless editor", blurb: `A cut every ${(60 / cuts).toFixed(1)} seconds, on average.` };
  if (has(cuts) && cuts <= 5 && cuts > 0) return { key: "patient", name: "Patient eye", blurb: `Long takes: a cut only every ${Math.round(60 / cuts)} seconds.` };
  if (has(br) && br >= 60) return { key: "airy", name: "Bright & airy", blurb: "High-key and light on its feet." };
  if (has(cf) && cf >= 45) return { key: "colorist", name: "Rich colorist", blurb: "A broad, vivid range of color." };
  return { key: "balanced", name: "Balanced eye", blurb: "Nothing extreme: an even mix of light, color and pace." };
}

export interface Trait {
  key: string;
  left: string;
  right: string;
  /** 0 (left end) to 1 (right end) on a fixed reference scale. */
  pos: number;
  /** What the marker says in a word. */
  word: string;
}

/** Fixed reference spans (display units), roughly the registry's typical ranges. */
const TRAITS: { key: string; left: string; right: string; lo: number; hi: number; words: [string, string, string] }[] = [
  { key: "brightness", left: "darker", right: "brighter", lo: 15, hi: 75, words: ["dark", "mid-tone", "bright"] },
  { key: "warmth", left: "cooler", right: "warmer", lo: -3, hi: 4, words: ["cool", "neutral", "warm"] },
  { key: "saturation", left: "muted", right: "vivid", lo: 0, hi: 8, words: ["muted", "natural", "vivid"] },
  { key: "cut_rate", left: "slower cuts", right: "faster cuts", lo: 0, hi: 20, words: ["slow", "steady", "fast"] },
];

/** Up to four meters; a measure the film doesn't have (cutting needs deep analysis) is skipped. */
export function traitMeters(m: M): Trait[] {
  const out: Trait[] = [];
  for (const t of TRAITS) {
    const v = m[t.key];
    if (!has(v)) continue;
    const pos = Math.min(1, Math.max(0, (v - t.lo) / (t.hi - t.lo)));
    out.push({ key: t.key, left: t.left, right: t.right, pos, word: pos < 0.35 ? t.words[0] : pos > 0.65 ? t.words[2] : t.words[1] });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Time

/** "0:00", "0:30", "1:52" (hours:minutes) for films, "m:ss" for anything under an hour. */
export function tickLabel(seconds: number, hoursAndMinutes: boolean): string {
  const s = Math.max(0, Math.round(seconds));
  if (hoursAndMinutes) {
    const m = Math.floor(s / 60);
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  }
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface Tick {
  /** Position along the strip, 0–1. */
  at: number;
  label: string;
}

/** Ticks for a strip that spans `duration` seconds: 0:00, round steps, and the end. */
export function tickTimes(duration: number, maxTicks = 5): Tick[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const hm = duration >= 3600;
  const step = [10, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200].find((s) => duration / s <= maxTicks - 1) ?? 7200;
  const ticks: Tick[] = [{ at: 0, label: tickLabel(0, hm) }];
  for (let t = step; t < duration * 0.92; t += step) ticks.push({ at: t / duration, label: tickLabel(t, hm) });
  ticks.push({ at: 1, label: tickLabel(duration, hm) });
  return ticks;
}

/** `n` indices spread evenly over `len` items, first and last included. */
export function pickEven(len: number, n: number): number[] {
  if (len <= 0 || n <= 0) return [];
  if (len <= n) return Array.from({ length: len }, (_, i) => i);
  if (n === 1) return [Math.floor(len / 2)];
  return Array.from({ length: n }, (_, i) => Math.round((i * (len - 1)) / (n - 1)));
}
