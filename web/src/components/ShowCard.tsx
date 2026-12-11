import { Link } from "react-router";
import type { FilmCard } from "../api";
import { episodeOf, seasonOf } from "../lib/format";
import { Strip } from "./Strip";

export interface Show {
  name: string;
  episodes: FilmCard[];
  groupId: number | null;
}

/** Fold episodes ("Show S01E02") into one entry per show, in the order they first appear. */
export function foldShows(films: FilmCard[], groups: { id: number; name: string }[] = []): (FilmCard | Show)[] {
  const out: (FilmCard | Show)[] = [];
  const shows = new Map<string, Show>();
  for (const f of films) {
    const ep = episodeOf(f.title);
    if (!ep) {
      out.push(f);
      continue;
    }
    let show = shows.get(ep.show);
    if (!show) {
      show = { name: ep.show, episodes: [], groupId: groups.find((g) => g.name === ep.show)?.id ?? null };
      shows.set(ep.show, show);
      out.push(show);
    }
    show.episodes.push(f);
  }
  for (const s of shows.values()) s.episodes.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  return out;
}

export const isShow = (x: FilmCard | Show): x is Show => "episodes" in x;

function seasons(show: Show): string {
  const set = new Set(show.episodes.map((e) => seasonOf(e.title)).filter((n) => n != null));
  const n = show.episodes.length;
  const eps = `${n} episode${n === 1 ? "" : "s"}`;
  return set.size === 1 ? `Season ${[...set][0]} · ${eps}` : `${set.size} seasons · ${eps}`;
}

/** One card for a whole show: a frame, then one color band per episode, in order. */
export function ShowCard({ show }: { show: Show }) {
  const first = show.episodes.find((e) => e.still) ?? show.episodes[0]!;
  const to = show.groupId ? `/groups/${show.groupId}` : `/?q=${encodeURIComponent(show.name)}`;
  const analyzed = show.episodes.filter((e) => e.tier).length;
  return (
    <article className="card show-card">
      <Link to={to} className="frame" aria-label={show.name}>
        {first.still ? <img src={first.still} alt="" loading="lazy" /> : <div className="pending">waiting for analysis</div>}
        <span className="show-badge">Series</span>
      </Link>
      <div className="show-bands" aria-label="Dominant color of each episode across its runtime, beginning to end">
        {show.episodes.map((e) => (
          <Link key={e.id} to={`/films/${e.id}`} title={e.title} className="show-band">
            <span className="code">{episodeOf(e.title)?.code.replace(/^S\d+/, "")}</span>
            <Strip colors={e.strip} height={8} radius={2} />
          </Link>
        ))}
      </div>
      <div className="body">
        <Link to={to} className="title" title={show.name}>
          {show.name}
        </Link>
        <div className="meta">
          {seasons(show)}
          {analyzed < show.episodes.length ? ` · ${analyzed} analyzed` : ""}
        </div>
      </div>
    </article>
  );
}
