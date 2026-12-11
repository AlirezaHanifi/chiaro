import { Link } from "react-router";
import { isAnalyzing, type FilmCard as Card, type FilmStatus, type Tier } from "../api";
import { useSelection } from "../selection";
import { Strip } from "./Strip";
import { EpisodeTitle } from "./EpisodeTitle";

export function TierBadge({ tier, status, progress }: { tier: Tier | null; status: FilmStatus; progress?: number | null }) {
  if (status === "failed") return <span className="badge failed" title="Analysis failed; see Status">● failed</span>;
  if (status === "offline") return <span className="badge" title="File not found at last scan">○ offline</span>;
  if (isAnalyzing(status))
    return (
      <span className="badge running">
        <span className="pulse" /> analyzing{progress != null ? ` ${Math.round(progress * 100)}%` : ""}
      </span>
    );
  if (!tier) return <span className="badge queued">○ queued</span>;
  return (
    <span className={`badge ${tier}`} title={tier === "deep" ? "Deep analysis: dense sampling and shot detection" : "Survey: fast keyframe sampling"}>
      {tier === "deep" ? "●" : "◐"} {tier}
    </span>
  );
}

export function FilmCardView({ film, selecting }: { film: Card; selecting: boolean }) {
  const sel = useSelection();
  const on = sel.has(film.id);
  return (
    <article className={`card ${on ? "selected" : ""} ${selecting ? "selecting" : ""}`}>
      <button
        type="button"
        className="select-box"
        aria-pressed={on}
        aria-label={on ? `Remove ${film.title} from selection` : `Select ${film.title}`}
        onClick={() => sel.toggle(film.id)}
      >
        {on ? "✓" : ""}
      </button>
      <Link to={`/films/${film.id}`} className="frame" aria-label={film.title}>
        {film.still ? (
          <img src={film.still} alt="" loading="lazy" />
        ) : (
          <div className="pending">{film.status === "failed" ? "analysis failed" : "waiting for analysis"}</div>
        )}
      </Link>
      <Strip className="strip" colors={film.strip} />
      <div className="body">
        <Link to={`/films/${film.id}`} className="title" title={film.title}>
          <EpisodeTitle title={film.title} />
        </Link>
        <div className="meta">
          {[film.year, film.directors.join(", ")].filter(Boolean).join(" · ") || " "}
        </div>
        <div className="row">
          <TierBadge tier={film.tier} status={film.status} progress={film.progress} />
          {film.flags.includes("monochrome") && <span className="chip">b&w</span>}
          {film.flags.includes("hdr_tonemapped") && <span className="chip">HDR</span>}
        </div>
      </div>
    </article>
  );
}
