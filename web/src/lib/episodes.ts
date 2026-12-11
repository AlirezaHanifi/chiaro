/** Helpers for charts and links that span many episodes (a whole show, several seasons). */
import { episodeOf, seasonOf } from "./format";

/** The most titles one comparison takes (the API's cap). */
export const COMPARE_MAX = 40;

/** The first `max` ids, and how many were left out. */
export function capIds(ids: number[], max = COMPARE_MAX): { ids: number[]; dropped: number } {
  const kept = ids.slice(0, max);
  return { ids: kept, dropped: ids.length - kept.length };
}

export function compareHref(ids: number[]): string {
  return `/compare?ids=${capIds(ids).ids.join(",")}`;
}

/** Add `more` to `current` without repeats, up to the cap. `dropped` is how many did not fit. */
export function mergeIds(current: number[], more: number[], max = COMPARE_MAX): { ids: number[]; dropped: number } {
  const out = [...current];
  let dropped = 0;
  for (const id of more) {
    if (out.includes(id)) continue;
    if (out.length >= max) dropped++;
    else out.push(id);
  }
  return { ids: out, dropped };
}

type Titled = { title: string; season?: number | null };

export function filmSeason(f: Titled): number | null {
  return f.season ?? seasonOf(f.title);
}

/** A run of members that share a season (members are in season order). `end` is inclusive. */
export interface SeasonRun {
  season: number | null;
  start: number;
  end: number;
}

export function seasonRuns(films: Titled[]): SeasonRun[] {
  const runs: SeasonRun[] = [];
  films.forEach((f, i) => {
    const season = filmSeason(f);
    const last = runs[runs.length - 1];
    if (last && last.season === season) last.end = i;
    else runs.push({ season, start: i, end: i });
  });
  return runs;
}

/** True when the members are episodes of more than one season. */
export function multiSeason(films: Titled[]): boolean {
  return new Set(films.map(filmSeason).filter((s) => s != null)).size > 1;
}

/** "S02E05 · Name" (the name only when known); falls back to the title for films. */
export function fullEpisodeLabel(f: { title: string; episode_title?: string | null }): string {
  const code = episodeOf(f.title)?.code;
  if (!code) return f.title;
  const name = f.episode_title?.trim();
  return name ? `${code} · ${name}` : code;
}

export interface AxisLabel {
  index: number;
  text: string;
  /** A season start ("S2"): printed bolder. */
  major: boolean;
}

/**
 * Which x labels to print for members laid out in `plotW` pixels. One season (or films): every
 * n-th label so labels of `labelPx` never touch. Several seasons: "S2" at each season start, and
 * between them a thinned set of episode codes that stay clear of the season labels.
 */
export function axisLabels(
  films: (Titled & { year?: number | null })[],
  plotW: number,
  labelPx = 34,
): AxisLabel[] {
  const n = films.length;
  if (n === 0 || plotW <= 0) return [];
  const step = plotW / n;
  const stride = Math.max(1, Math.ceil(labelPx / step));
  const short = (f: Titled & { year?: number | null }) => {
    const code = episodeOf(f.title)?.code;
    return code ? code.slice(code.indexOf("E")) : f.year ? String(f.year) : "?";
  };
  if (!multiSeason(films)) return films.flatMap((f, i) => (i % stride === 0 ? [{ index: i, text: short(f), major: false }] : []));
  const runs = seasonRuns(films);
  const starts = new Set(runs.map((r) => r.start));
  const out: AxisLabel[] = [];
  films.forEach((f, i) => {
    if (starts.has(i)) {
      out.push({ index: i, text: `S${filmSeason(f) ?? "?"}`, major: true });
      return;
    }
    const run = runs.find((r) => i >= r.start && i <= r.end);
    const fromStart = run ? i - run.start : i;
    // Minor labels count from the season start, so they stay in step and clear of "S2".
    const toNext = run && run.end + 1 < n ? (run.end + 1 - i) * step : Infinity;
    if (fromStart % stride === 0 && fromStart * step >= labelPx * 0.9 && toNext >= labelPx * 0.9) out.push({ index: i, text: short(f), major: false });
  });
  return out;
}
