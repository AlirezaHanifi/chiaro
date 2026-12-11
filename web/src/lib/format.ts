import type { MetricDef } from "../api";

/** 5025.4 → "1:23:45"; 95 → "1:35". */
export function clock(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "–";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** 7384 → "2 h 3 min". */
export function runtime(seconds: number | null | undefined): string {
  if (seconds == null) return "–";
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** Digits by magnitude so small ranges keep meaning and big numbers stay quiet. */
export function num(v: number | null | undefined, digits?: number): string {
  if (v == null || !Number.isFinite(v)) return "–";
  const d = digits ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  return v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function signed(v: number, digits?: number): string {
  return (v > 0 ? "+" : v < 0 ? "−" : "±") + num(Math.abs(v), digits);
}

export function pct(share: number, digits = 0): string {
  return `${(share * 100).toFixed(digits)}%`;
}

export function metricValue(def: MetricDef | undefined, v: number | null | undefined): string {
  if (v == null) return "–";
  const text = def?.signed ? signed(v, 1) : num(v, 1);
  return def?.unit === "%" ? `${text}%` : text;
}

export function unitLabel(def: MetricDef | undefined): string {
  if (!def || def.unit === "%") return "";
  return def.unit;
}

export function filmLabel(f: { title: string; year: number | null }): string {
  return f.year ? `${f.title} (${f.year})` : f.title;
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
  if (Number.isNaN(t)) return iso;
  const s = Math.round((now - t) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export const FLAG_TEXT: Record<string, string> = {
  hdr_tonemapped: "HDR picture, tone-mapped to SDR before measuring",
  letterboxed: "Letterbox bars detected and excluded",
  pillarboxed: "Pillarbox bars detected and excluded",
  monochrome: "Black-and-white film: color measures are near zero by nature",
  few_samples: "Few usable samples: values are less certain",
  credits_detected: "End credits detected and excluded from film-level values",
  sparse_keyframes: "Sparse keyframes: survey sampled fewer moments than usual",
};

/** Flags that make a film not directly comparable on color measures. */
export const CAVEAT_FLAGS = new Set(["monochrome", "few_samples", "hdr_tonemapped"]);

/** 1536 → "1.5 KB", 734003200 → "700 MB". */
export function bytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** "Show Name S01E02" → { show: "Show Name", code: "S01E02" }; null for films. */
export function episodeOf(title: string): { show: string; code: string } | null {
  const m = /^(.*\S)\s+(S\d+E\d+)$/.exec(title);
  return m ? { show: m[1]!, code: m[2]! } : null;
}

/** "Show Name S02E05" → 2; null for films. */
export function seasonOf(title: string): number | null {
  const code = episodeOf(title)?.code;
  return code ? Number(code.slice(1, code.indexOf("E"))) : null;
}

/** "Show Name S02E05" → "E05"; null for films. The season is already named by the page. */
export function shortCode(title: string): string | null {
  const code = episodeOf(title)?.code;
  return code ? code.slice(code.indexOf("E")) : null;
}

/** The title and subtitle line of a card: an episode reads "Show" over "S02E03 · Name · 2025 · dir. X",
 * a film "Title" over "2025 · dir. X". `code: false` leaves the episode code out of the subtitle. */
export function cardHeading(
  f: { title: string; year: number | null; directors: string[]; episode_title?: string | null },
  code = true,
): { title: string; sub: string } {
  const ep = episodeOf(f.title);
  const parts = [
    ep && code ? ep.code : null,
    ep && code ? f.episode_title?.trim() || null : null,
    f.year ? String(f.year) : null,
    f.directors.length ? `dir. ${f.directors.slice(0, 2).join(", ")}` : null,
  ].filter(Boolean);
  return { title: ep && code ? ep.show : f.title, sub: parts.join("  ·  ") };
}

/** "E05 · Good News About Hell" (name only when known); null for films. */
export function episodeLabel(f: { title: string; episode_title?: string | null }, max = 40): string | null {
  const code = shortCode(f.title);
  if (!code) return null;
  const name = f.episode_title?.trim();
  if (!name) return code;
  return `${code} · ${name.length > max ? `${name.slice(0, max - 1)}…` : name}`;
}
