import type { FilmCard, Swatch } from "../api";

/** One shareable line about a film: a big figure and what it means. */
export interface Fact {
  big: string;
  label: string;
  /** Higher is more worth showing. */
  weight: number;
}

type FilmLike = Pick<FilmCard, "id" | "title" | "metrics" | "palette" | "duration">;

/** Where the film sits in the owner's library for one measure, said the way a person would. */
function rank(film: FilmLike, library: FilmLike[], key: string, high: string, low: string): Fact | null {
  const v = film.metrics[key];
  const vals = library.map((f) => f.metrics[key]).filter((x): x is number => x != null);
  if (v == null || vals.length < 3) return null;
  const above = vals.filter((x) => x > v).length;
  const below = vals.filter((x) => x < v).length;
  const n = vals.length;
  if (above === 0) return { big: `#1`, label: `${high} of your ${n} titles`, weight: 10 };
  if (below === 0) return { big: `#1`, label: `${low} of your ${n} titles`, weight: 10 };
  if (above === 1) return { big: "2nd", label: `${high} of your ${n} titles`, weight: 6 };
  if (below === 1) return { big: "2nd", label: `${low} of your ${n} titles`, weight: 6 };
  const share = Math.round((below / (n - 1)) * 100);
  if (share >= 75) return { big: `top ${Math.max(1, 100 - share)}%`, label: `${high} in your library`, weight: 3 };
  if (share <= 25) return { big: `top ${Math.max(1, share)}%`, label: `${low} in your library`, weight: 3 };
  return null;
}

export function topColor(palette: Swatch[]): Swatch | undefined {
  return [...palette].sort((a, b) => b.share - a.share)[0];
}

/** The most telling facts about a film, best first. */
export function filmFacts(film: FilmLike, library: FilmLike[] = []): Fact[] {
  const m = film.metrics;
  const out: Fact[] = [];
  const add = (f: Fact | null) => f && out.push(f);
  add(rank(film, library, "brightness", "brightest", "darkest"));
  add(rank(film, library, "colorfulness", "most colorful", "least colorful"));
  add(rank(film, library, "teal_orange", "most teal-and-orange", "least teal-and-orange"));
  add(rank(film, library, "cut_rate", "fastest-cut", "slowest-cut"));
  if (m.shadows != null) add({ big: `${Math.round(m.shadows)}%`, label: "of the picture sits in shadow", weight: m.shadows > 40 ? 7 : 3 });
  if (m.highlights != null && m.highlights > 15) add({ big: `${Math.round(m.highlights)}%`, label: "of the picture is in bright highlights", weight: 5 });
  if (m.cut_rate != null && film.duration) {
    const shots = Math.round((m.cut_rate * film.duration) / 60 / 10) * 10;
    add({ big: `≈${shots.toLocaleString("en")}`, label: m.shot_length != null ? `shots, a cut every ${m.shot_length.toFixed(1)} s` : "shots", weight: 6 });
  }
  if (m.teal_orange != null && m.teal_orange >= 30) add({ big: `${Math.round(m.teal_orange)}%`, label: "teal & orange: the blockbuster look", weight: 5 });
  if (m.warmth != null && Math.abs(m.warmth) >= 3)
    add({ big: m.warmth > 0 ? "warm" : "cool", label: m.warmth > 0 ? "amber leaning picture overall" : "blue leaning picture overall", weight: 4 });
  if (m.saturation != null && m.saturation < 4) add({ big: "muted", label: "barely saturated: close to monochrome", weight: 5 });
  const top = topColor(film.palette);
  if (top) add({ big: `${Math.round(top.share * 100)}%`, label: `of the screen is ${top.name}`, weight: 4 });
  // Keep one fact per subject: ranks win over raw numbers.
  return out.sort((a, b) => b.weight - a.weight);
}
