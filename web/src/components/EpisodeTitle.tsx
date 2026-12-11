import { episodeOf } from "../lib/format";

/** "Long Show Name S01E02" keeps the episode code visible when the show name is cut short.
 * `episodeTitle` adds the name after the code; `short` drops the show and season, which the
 * page names already: "E02 · Good News About Hell". */
export function EpisodeTitle({
  title,
  episodeTitle,
  short = false,
}: {
  title: string;
  episodeTitle?: string | null;
  /** Drop the show name and season: "E02 · Name". */
  short?: boolean;
}) {
  const ep = episodeOf(title);
  if (!ep) return <>{title}</>;
  const name = episodeTitle?.trim();
  if (short) {
    return (
      <span className="ep-title">
        <span className="code">{ep.code.slice(ep.code.indexOf("E"))}</span>
        {name && <span className="show">· {name}</span>}
      </span>
    );
  }
  return (
    <span className="ep-title">
      <span className="show">{ep.show}</span>
      <span className="code">{ep.code}</span>
      {name && <span className="show faint">· {name}</span>}
    </span>
  );
}
