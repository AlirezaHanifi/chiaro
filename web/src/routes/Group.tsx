import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { type ShareCardDef, ShareButton, slug } from "../components/ShareDialog";
import { PanelShare } from "../components/PaletteShare";
import { drawMembersCard, drawSeasonsCard } from "../lib/chartCards";
import { drawGroupCard } from "../lib/shareCards";
import { api, type Evolution, type Group, type Season, useApi, useMetrics } from "../api";
import { Dialog } from "../components/Dialog";
import { EpisodeTitle } from "../components/EpisodeTitle";
import { EvolutionChart } from "../components/EvolutionChart";
import { FilmPicker } from "../components/FilmPicker";
import { MetricSelect, MetricTerm } from "../components/MetricTerm";
import { PaletteBar } from "../components/Palette";
import { SeasonsView } from "../components/SeasonsView";
import { SeriesMatchBar } from "../components/SeriesMatch";
import { Strip } from "../components/Strip";
import { assignSlots, SCATTER_SLOTS, seriesVar } from "../lib/color";
import { COMPARE_MAX, compareHref } from "../lib/episodes";
import { metricValue, seasonOf } from "../lib/format";

function directorOf(f: Evolution["films"][number]): string | null {
  return f.directors[0] ?? null;
}

function RenameDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(group.name);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title="Rename collection" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(`/groups/${group.id}`, { method: "PATCH", json: { name: name.trim() } });
            qc.invalidateQueries();
            onClose();
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <div className="field">
          <label htmlFor="g-name">Name</label>
          <input id="g-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function GroupView() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { byKey } = useMetrics();
  const group = useApi<Group>(`/groups/${id}`);
  const series = group.data?.series ?? false;
  const seasons = useApi<Season[]>(series ? `/groups/${id}/seasons` : null);
  const seasonList = seasons.data ?? [];
  // Level 2 when `?season=N` is given, or when the series has a single season.
  const seasonParam = Number(params.get("season")) || null;
  const seasonNo = !series ? null : (seasonParam ?? (seasonList.length === 1 ? seasonList[0]!.season : null));
  const level1 = series && seasonNo == null;
  const evoPath = !series ? `/groups/${id}/evolution` : seasonNo != null ? `/groups/${id}/evolution?season=${seasonNo}` : null;
  const evo = useApi<Evolution>(evoPath);
  // Level 2 can show the whole show (`&span=all`); level 1 always shows it, under the season chart.
  const showAll = series && seasonNo != null && params.get("span") === "all" && seasonList.length > 1;
  const allPath = series && (level1 || showAll) ? `/groups/${id}/evolution` : null;
  const evoAll = useApi<Evolution>(allPath);
  const setSpan = (all: boolean) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (all) n.set("span", "all");
        else n.delete("span");
        return n;
      },
      { replace: true },
    );
  const [metric, setMetric] = useState("brightness");
  const [renaming, setRenaming] = useState(false);

  if (group.error) return <div className="empty">{group.error.message}</div>;
  if (!group.data || (series && !seasons.data) || (evoPath != null && !evo.data)) return <div className="skeleton" style={{ height: 420 }} />;
  const g = group.data;
  const e = evo.data;
  const custom = g.kind === "custom";
  const memberIds = g.films.map((f) => f.id);
  const setMembers = async (ids: number[]) => {
    await api(`/groups/${g.id}/members`, { method: "PUT", json: { film_ids: ids } });
    qc.invalidateQueries();
  };
  const isSeries = series;
  const films = isSeries && seasonNo != null ? g.films.filter((f) => seasonOf(f.title) === seasonNo) : g.films;
  const years = films.map((f) => f.year).filter((y): y is number => y != null);
  const thisSeason = seasonList.find((x) => x.season === seasonNo);
  const seasonIdx = seasonList.findIndex((x) => x.season === seasonNo);
  const prevSeason = seasonIdx > 0 ? seasonList[seasonIdx - 1] : undefined;
  const nextSeason = seasonIdx >= 0 ? seasonList[seasonIdx + 1] : undefined;
  const episodes = (n: number) => `${n} episode${n === 1 ? "" : "s"}`;
  const seasonLine = level1
    ? `${seasonList.length} season${seasonList.length === 1 ? "" : "s"} · ${episodes(g.films.length)}`
    : `Season ${seasonNo} · ${episodes(thisSeason?.count ?? films.length)}`;
  const slots = assignSlots((e?.films ?? []).map(directorOf), SCATTER_SLOTS);
  const def = byKey[metric];
  const typical = e?.typical.values ?? {};
  const multi = seasonList.length > 1;
  const seasonLink = (n: number) => `/groups/${g.id}?season=${n}`;
  /** Everything this page can share, in the order of the dialog: the group, the members one by one,
   * and (series with several seasons) the seasons. The chosen measure follows the page. */
  const shareCards = (): ShareCardDef[] => {
    const noun = isSeries ? "Episode" : "Film";
    const analyzedFilms = e ? e.films : g.films.filter((f) => f.tier);
    const cards: ShareCardDef[] = [
      {
        key: "group",
        label: isSeries ? "Series" : "Group",
        frame: true,
        file: (format) => `${slug(g.name)}-${format}.png`,
        draw: (canvas, o) =>
          drawGroupCard(
            canvas,
            g.name,
            isSeries ? "series" : g.kind === "custom" ? "collection" : g.kind,
            isSeries ? seasonLine : `${analyzedFilms.length} films${years.length ? ` · ${yearSpan(years)}` : ""}`,
            analyzedFilms,
            o,
          ),
      },
      {
        key: "members",
        label: `${noun} by ${noun.toLowerCase()}`,
        file: (format) => `${slug(g.name)}-${noun.toLowerCase()}-by-${noun.toLowerCase()}-${format}.png`,
        draw: async (canvas, o) => {
          // Level 1 of a series has not loaded the evolution; fetch the whole series for the card.
          const whole = level1 || showAll;
          const evolution = (whole ? evoAll.data : e) ?? (await api<Evolution>(`/groups/${g.id}/evolution${whole || seasonNo == null ? "" : `?season=${seasonNo}`}`));
          await drawMembersCard(
            canvas,
            { name: g.name, series: isSeries, season: isSeries && !whole ? seasonNo : null, highlightSeason: showAll ? seasonNo : null },
            evolution.films,
            def,
            metric,
            o,
          );
        },
      },
    ];
    if (isSeries && seasonList.length > 1)
      cards.push({
        key: "seasons",
        label: "Season by season",
        file: (format) => `${slug(g.name)}-season-by-season-${format}.png`,
        draw: (canvas, o) => drawSeasonsCard(canvas, g.name, seasonList, def, metric, o),
      });
    return cards;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <nav className="row crumbs" aria-label="Breadcrumb" style={{ marginBottom: 4 }}>
            <Link to={`/groups?kind=${g.kind}`} className="muted small">
              {g.kind === "custom" ? "Collections" : isSeries ? "Series" : g.kind === "franchise" ? "Franchises" : "Directors"}
            </Link>
            {isSeries && !level1 && multi && (
              <>
                <span className="faint small">›</span>
                <Link to={`/groups/${g.id}`} className="muted small">
                  {g.name}
                </Link>
                <span className="faint small">›</span>
                <span className="small" aria-current="page">
                  Season {seasonNo}
                </span>
              </>
            )}
          </nav>
          <h1>{isSeries && !level1 && multi ? `Season ${seasonNo}` : g.name}</h1>
          <p className="sub">
            {isSeries ? (multi && !level1 ? `${g.name} · ${seasonLine.replace(/^Season \d+ · /, "")}` : seasonLine) : `${g.films.length} ${g.episodes ? "episode" : "film"}${g.films.length === 1 ? "" : "s"}`}
            {years.length ? ` · ${yearSpan(years)}` : ""}
            {e?.pending.length ? ` · ${e.pending.length} still waiting for analysis` : ""}
          </p>
          {isSeries && !level1 && multi && (
            <p className="row small" style={{ marginTop: 4 }}>
              {prevSeason ? <Link to={seasonLink(prevSeason.season)}>‹ Season {prevSeason.season}</Link> : <span className="faint">‹</span>}
              <span className="faint">·</span>
              {nextSeason ? <Link to={seasonLink(nextSeason.season)}>Season {nextSeason.season} ›</Link> : <span className="faint">›</span>}
            </p>
          )}
        </div>
        <span className="spacer" />
        {(level1 ? seasonList.length > 0 : !!e && e.films.length > 1) && (
          <ShareButton title={`Share ${g.name}`} cards={shareCards} initial={level1 && multi ? "seasons" : undefined} />
        )}
        {custom && <FilmPicker exclude={memberIds} placeholder="Add a film to this collection…" onPick={(f) => setMembers([...memberIds, f.id])} />}
        {!level1 && <button
          type="button"
          className="btn primary"
          disabled={!e || e.films.length < 2}
          title={e && e.films.length > COMPARE_MAX ? `Compare takes up to ${COMPARE_MAX} titles: the first ${COMPARE_MAX} are used.` : undefined}
          onClick={() => e && navigate(compareHref(e.films.map((f) => f.id)))}
        >
          Compare these films
        </button>}
        <Link className="btn" to={`/?group=${g.id}`}>
          Show in library
        </Link>
        {custom && (
          <>
            <button type="button" className="btn ghost" onClick={() => setRenaming(true)}>
              Rename
            </button>
            <button
              type="button"
              className="btn ghost danger"
              onClick={async () => {
                if (!window.confirm(`Delete the collection “${g.name}”? The films stay in your library.`)) return;
                await api(`/groups/${g.id}`, { method: "DELETE" });
                qc.invalidateQueries();
                navigate("/groups?kind=custom");
              }}
            >
              Delete
            </button>
          </>
        )}
      </div>

      {isSeries && <SeriesMatchBar groupId={g.id} name={g.name} externalId={g.external_id} />}

      {level1 ? (
        <SeasonsView
          groupId={g.id}
          seasons={seasonList}
          metric={metric}
          setMetric={setMetric}
          def={def}
          cards={shareCards}
          ready={new Set(g.films.filter((f) => f.tier).map((f) => f.id))}
          episodes={evoAll.data}
        />
      ) : !e || e.films.length === 0 ? (
        <div className="empty">
          <h2>Nothing analyzed yet</h2>
          <p>The evolution view appears once films in this group have been analyzed.</p>
        </div>
      ) : (
        <>
          <div className="evo-films" style={{ gridTemplateColumns: `repeat(${e.films.length}, minmax(120px, 1fr))`, overflowX: "auto" }}>
            {e.films.map((f) => {
              const d = directorOf(f);
              const slot = d != null ? slots.get(d) : undefined;
              return (
                <div className="evo-film" key={f.id}>
                  <Link to={`/films/${f.id}`}>{f.still ? <img src={f.still} alt="" loading="lazy" /> : <span className="ph" />}</Link>
                  <Strip colors={f.strip} height={8} radius={2} />
                  <Link to={`/films/${f.id}`} className="name" title={f.episode_title ? `${f.title}: ${f.episode_title}` : f.title}>
                    <EpisodeTitle title={f.title} episodeTitle={f.episode_title} short={isSeries} />
                  </Link>
                  <span className="faint small row" style={{ gap: 6 }}>
                    {f.year}
                    {d && (
                      <>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: slot == null ? "var(--other)" : seriesVar(slot) }} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d}</span>
                      </>
                    )}
                    {custom && (
                      <button
                        type="button"
                        className="btn ghost small"
                        style={{ marginLeft: "auto" }}
                        aria-label={`Remove ${f.title} from collection`}
                        onClick={() => setMembers(memberIds.filter((x) => x !== f.id))}
                      >
                        ×
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          <section className="panel section">
            <header>
              <h2>
                How the <MetricTerm metric={metric} /> changes from {isSeries ? "episode to episode" : "film to film"}
              </h2>
              <span className="spacer" />
              {isSeries && multi && (
                <div className="seg" role="group" aria-label="Episodes shown">
                  <button type="button" className={!showAll ? "on" : ""} aria-pressed={!showAll} onClick={() => setSpan(false)}>
                    Season {seasonNo}
                  </button>
                  <button type="button" className={showAll ? "on" : ""} aria-pressed={showAll} onClick={() => setSpan(true)}>
                    All seasons
                  </button>
                </div>
              )}
              <MetricSelect value={metric} onChange={setMetric} />
              {e.films.length >= 2 && <PanelShare title={`Share ${g.name}`} cards={shareCards} initial="members" />}
            </header>
            {showAll && !evoAll.data ? (
              <div className="skeleton" style={{ height: 300 }} />
            ) : e.films.length < 2 && !showAll ? (
              <p className="muted">Add a second analyzed film to see change over time.</p>
            ) : (
              <EvolutionChart evo={showAll && evoAll.data ? evoAll.data : e} metric={metric} def={def} highlightSeason={showAll ? seasonNo : null} />
            )}
            <p className="faint small" style={{ marginTop: 6 }}>
              Dots are {isSeries ? "episode" : "film"} values, the faint bars the middle 80% of each {isSeries ? "episode" : "film"}'s moments. Shaded gaps mark the biggest shifts in this measure.
              {showAll ? ` Season ${seasonNo} is softly shaded; dividers mark the seasons.` : ""} Click a dot to open it.
            </p>
          </section>

          <div className="grid-2 section">
            <section className="panel">
              <h2>Biggest shifts</h2>
              {e.shifts.length === 0 ? (
                <p className="muted">No film-to-film change stands out: the look is consistent across the group.</p>
              ) : (
                <div className="callouts">
                  {e.shifts.slice(0, 6).map((s) => (
                    <div
                      className="callout"
                      key={`${s.from_id}-${s.to_id}-${s.metric}`}
                      style={{ cursor: s.metric !== "palette" ? "pointer" : undefined }}
                      onClick={() => s.metric !== "palette" && setMetric(s.metric)}
                    >
                      {s.text}
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="panel">
              <h2>{g.kind === "director" ? "Typical look" : "The group's look"}</h2>
              <PaletteBar palette={e.typical.palette} height={28} />
              <table className="data" style={{ marginTop: 12 }}>
                <thead>
                  <tr>
                    <th>Measure</th>
                    <th className="num">Mean</th>
                    <th className="num">Range across films</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(typical).map(([k, v]) => (
                    <tr key={k}>
                      <td>
                        <MetricTerm metric={k} />
                      </td>
                      <td className="num">{metricValue(byKey[k], v.mean)}</td>
                      <td className="num muted">
                        {metricValue(byKey[k], v.min)} to {metricValue(byKey[k], v.max)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          {e.eras.length > 0 && (
            <section className="section">
              <h2>Directors' eras</h2>
              <div className="grid-2" style={{ marginTop: 12 }}>
                {e.eras.map((era) => (
                  <div className="panel" key={era.directors.join("|") + era.film_ids[0]}>
                    <h3>{era.directors.join(" & ") || "Unknown director"}</h3>
                    <p className="muted small" style={{ marginBottom: 8 }}>
                      {era.film_ids.length} {g.episodes ? "episode" : "film"}{era.film_ids.length === 1 ? "" : "s"}:{" "}
                      {era.film_ids
                        .map((fid) => e.films.find((f) => f.id === fid))
                        .filter(Boolean)
                        .map((f) => f!.title)
                        .join(", ")}
                    </p>
                    <p>{era.summary}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {renaming && <RenameDialog group={g} onClose={() => setRenaming(false)} />}
    </>
  );
}

const yearSpan = (years: number[]) => (Math.min(...years) === Math.max(...years) ? String(years[0]) : `${Math.min(...years)}–${Math.max(...years)}`);
