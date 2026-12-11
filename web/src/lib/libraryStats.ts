/** Numbers about the whole library, and the records (darkest, fastest cutting, ...) behind the
 * "My library in numbers" card. Everything is computed here from the films the page already loaded. */
import type { FilmCard, MetricDef, Swatch } from "../api";
import { episodeOf, metricValue, unitLabel } from "./format";

export interface LibraryCounts {
  /** Titles that are not episodes. */
  films: number;
  /** Series, each counted once however many episodes it has. */
  shows: number;
  episodes: number;
  hours: number;
}

export function libraryCounts(films: Pick<FilmCard, "title" | "duration">[]): LibraryCounts {
  const shows = new Set<string>();
  let single = 0;
  let episodes = 0;
  let secs = 0;
  for (const f of films) {
    secs += f.duration ?? 0;
    const ep = episodeOf(f.title);
    if (ep) {
      shows.add(ep.show);
      episodes++;
    } else single++;
  }
  return { films: single, shows: shows.size, episodes, hours: secs / 3600 };
}

/** The record each superlative looks for: [label, metric, direction]. First available wins, in this order. */
const CANDIDATES: [string, string, "max" | "min"][] = [
  ["Darkest", "brightness", "min"],
  ["Brightest", "brightness", "max"],
  ["Most colorful", "colorfulness", "max"],
  ["Fastest cutting", "cut_rate", "max"],
  ["Warmest", "warmth", "max"],
  ["Coolest", "warmth", "min"],
  ["Most teal and orange", "teal_orange", "max"],
  ["Most muted", "saturation", "min"],
];

export interface Superlative {
  label: string;
  metric: string;
  title: string;
  year: number | null;
  /** Formatted value with its unit, e.g. "23.4 L×100". */
  value: string;
  palette: Swatch[];
}

/**
 * Up to `max` records across single films (episodes are left out). A measure needs at least
 * `minFilms` films that have it, or "the darkest" means nothing; missing measures are skipped.
 */
export function pickSuperlatives(films: FilmCard[], defs: Record<string, MetricDef>, max = 6, minFilms = 3): Superlative[] {
  const pool = films.filter((f) => !episodeOf(f.title));
  const out: Superlative[] = [];
  for (const [label, metric, dir] of CANDIDATES) {
    if (out.length >= max) break;
    const def = defs[metric];
    if (!def) continue;
    const have = pool.filter((f) => f.metrics[metric] != null && Number.isFinite(f.metrics[metric]));
    if (have.length < minFilms) continue;
    const best = have.reduce((a, b) => ((b.metrics[metric] as number) > (a.metrics[metric] as number) === (dir === "max") ? b : a));
    const v = best.metrics[metric] as number;
    const unit = unitLabel(def);
    out.push({ label, metric, title: best.title, year: best.year, value: `${metricValue(def, v)}${unit ? ` ${unit}` : ""}`, palette: best.palette });
  }
  return out;
}
