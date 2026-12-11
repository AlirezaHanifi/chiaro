import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api, isAnalyzing, type FilmCard, type FilmDetail, type MetricDef, type Series, type Similar, useApi, useMetrics } from "../api";
import { ColorTimeline } from "../components/ColorTimeline";
import { EditDialog } from "../components/EditDialog";
import { TierBadge } from "../components/FilmCard";
import { HueRing } from "../components/HueRing";
import { MoodStream } from "../components/MoodStream";
import { MoodsPanel } from "../components/MoodsPanel";
import { PacingTrack } from "../components/PacingTrack";
import { StillPalette } from "../components/StillPalette";
import { VocabularyGrid } from "../components/VocabularyGrid";
import { MetricTerm } from "../components/MetricTerm";
import { MatchDialog } from "../components/MatchDialog";
import { filmCards, PalettePanel, PanelShare } from "../components/PaletteShare";
import { SeriesChart } from "../components/SeriesChart";
import { useWidth } from "../components/useWidth";
import { clock, episodeLabel, episodeOf, FLAG_TEXT, metricValue, pct, relativeTime, runtime, signed, unitLabel } from "../lib/format";
import { filmFacts } from "../lib/facts";
import { pacingSentences } from "../lib/pacing";
import { linear } from "../lib/scale";
import { useSelection } from "../selection";

const CURVE_METRICS = ["brightness", "contrast", "colorfulness", "saturation", "warmth"];

function RangeMini({ def, v }: { def: MetricDef; v: { value: number; p10: number | null; p90: number | null } }) {
  const [lo, hi] = def.range;
  const x = linear([lo, hi], [0, 100]);
  const c = (n: number) => Math.min(100, Math.max(0, x(n)));
  return (
    <svg viewBox="0 0 100 8" preserveAspectRatio="none" width="100%" height={8} aria-hidden>
      <rect x={0} y={3} width={100} height={2} rx={1} fill="var(--surface-3)" />
      {v.p10 != null && v.p90 != null && <rect x={c(v.p10)} y={2} width={Math.max(1, c(v.p90) - c(v.p10))} height={4} rx={2} fill="var(--series-1)" opacity={0.45} />}
      <rect x={c(v.value) - 0.8} y={0} width={1.6} height={8} rx={0.8} fill="var(--ink)" />
    </svg>
  );
}

function Tiles({ film }: { film: FilmDetail }) {
  const { list } = useMetrics();
  return (
    <div className="tiles">
      {list.map((def) => {
        const v = film.metrics_full[def.key];
        return (
          <div className="tile" key={def.key}>
            <span className="label">
              <MetricTerm metric={def.key} />
            </span>
            {v ? (
              <>
                <span className="value tabular">
                  {metricValue(def, v.value)}
                  {unitLabel(def) && <small>{unitLabel(def)}</small>}
                </span>
                <RangeMini def={def} v={v} />
                <span className="faint small tabular">
                  {v.p10 != null && v.p90 != null ? `moments ${metricValue(def, v.p10)} to ${metricValue(def, v.p90)}` : "film-level value"}
                </span>
              </>
            ) : (
              <span className="faint small">{def.tier === "deep" ? "after deep analysis" : "not measured"}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CutTicks({ cuts, duration }: { cuts: number[]; duration: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <div ref={ref} className="row" style={{ gap: 10, marginTop: 6 }}>
      <svg width={width} height={10} role="img" aria-label={`${cuts.length} shot changes`} style={{ display: "block" }}>
        {cuts.map((t) => {
          const x = (t / duration) * width;
          return <line key={t} x1={x} x2={x} y1={0} y2={10} stroke="var(--ink-3)" strokeWidth={1} />;
        })}
      </svg>
    </div>
  );
}

function SimilarFilms({ id }: { id: number }) {
  const { byKey } = useMetrics();
  const sims = useApi<Similar[]>(`/films/${id}/similar?limit=6`);
  if (!sims.data || sims.data.length === 0) return <p className="muted">Look-alikes appear once more films are analyzed.</p>;
  return (
    <div className="similar-list">
      {sims.data.map((s) => {
        const d = s.differences[0];
        const def = d ? byKey[d.metric] : undefined;
        return (
          <Link className="similar-item" to={`/films/${s.film.id}`} key={s.film.id}>
            {s.film.still ? <img src={s.film.still} alt="" loading="lazy" /> : <span className="ph" />}
            <span style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.film.title}</div>
              <div className="faint small">
                {s.film.year ?? ""}
                {d && def && Math.abs(d.scaled) >= 0.25 && ` · ${signed(d.delta, 1)} ${def.name.toLowerCase()}`}
                {d && Math.abs(d.scaled) < 0.25 && " · measures nearly identical"}
              </div>
            </span>
            <span className="score" title="Visual similarity, 0–100">
              {Math.round(s.similarity)}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function FilmView() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const sel = useSelection();
  const { byKey, list: metricList } = useMetrics();
  const film = useApi<FilmDetail>(`/films/${id}`, {
    refetchInterval: (q) => (q.state.data && ((isAnalyzing(q.state.data.status) || q.state.data.status === "queued")) ? 3000 : false),
  });
  const series = useApi<Series>(film.data?.tier ? `/films/${id}/series?bins=240` : null);
  const [metric, setMetric] = useState("brightness");
  const [hover, setHover] = useState<number | null>(null);
  const [still, setStill] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [matching, setMatching] = useState(false);
  const library = useApi<{ films: FilmCard[] }>("/films?limit=500", { staleTime: 60_000 });
  const [busy, setBusy] = useState<string | null>(null);

  if (film.error) return <div className="empty">{film.error.message}</div>;
  if (!film.data) return <div className="skeleton" style={{ height: 420 }} />;
  const f = film.data;
  const stillIdx = still ?? Math.floor(f.stills.length / 2);
  const hero = f.stills[stillIdx];
  const moods = f.mood_bins && f.moods?.length ? f.moods : [];
  const hasCuts = !!f.cuts && f.cuts.length > 0 && !!f.duration;
  const sentences = pacingSentences({ cuts: f.cuts, duration: f.duration, creditsStart: f.exclusions?.credits_start, moods, deep: f.tier === "deep" });
  const act = async (name: string, path: string) => {
    setBusy(name);
    try {
      await api(path, { method: "POST" });
      qc.invalidateQueries();
    } finally {
      setBusy(null);
    }
  };
  // One list of cards for every Share button on this page, so any of them can tick several.
  const shareFilm = { ...f, still: hero?.url ?? f.still };
  const cards = () =>
    filmCards({
      data: { title: f.title, episode_title: f.episode_title, year: f.year, directors: f.directors, palette: f.palette, strip: f.strip, frame: hero?.url ?? f.still },
      film: shareFilm,
      facts: filmFacts(f, library.data?.films ?? []),
      metrics: metricList,
      brightness: byKey.brightness,
      series: series.data ?? null,
    });
  const shareTitle = `Share ${f.title}`;
  // An episode: Show › Season N › E03 · Episode title, the show and season linking to the series page.
  const ep = f.season != null && f.episode != null ? episodeOf(f.title) : null;
  const showGroup = ep ? (f.groups.find((g) => g.kind === "franchise" && g.name === ep.show) ?? f.groups.find((g) => g.kind === "franchise")) : undefined;
  const ex = f.exclusions;
  const primary = f.media.find((m) => m.primary);

  return (
    <>
      <div className="film-head">
        <div>
          {ep && (
            <nav className="row crumbs" aria-label="Breadcrumb" style={{ marginBottom: 4 }}>
              {showGroup ? (
                <Link to={`/groups/${showGroup.id}`} className="muted small">
                  {ep.show}
                </Link>
              ) : (
                <span className="muted small">{ep.show}</span>
              )}
              <span className="faint small">›</span>
              {showGroup ? (
                <Link to={`/groups/${showGroup.id}?season=${f.season}`} className="muted small">
                  Season {f.season}
                </Link>
              ) : (
                <span className="muted small">Season {f.season}</span>
              )}
              <span className="faint small">›</span>
              <span className="small" aria-current="page">
                {episodeLabel(f, 60)}
              </span>
            </nav>
          )}
          <h1>
            {f.title} {f.year && <span className="muted" style={{ fontWeight: 400 }}>({f.year})</span>}
          </h1>
          {f.episode_title && <p className="sub">{f.episode_title}</p>}
          <div className="facts">
            {f.original_title && f.original_title !== f.title && <span>{f.original_title}</span>}
            {f.groups
              .filter((g) => g.kind === "director")
              .map((g) => (
                <Link className="chip" key={g.id} to={`/groups/${g.id}`}>
                  dir. {g.name}
                </Link>
              ))}
            {f.groups
              .filter((g) => g.kind !== "director")
              .map((g) => (
                <Link className="chip" key={g.id} to={`/groups/${g.id}`}>
                  {g.name}
                </Link>
              ))}
            {f.duration && <span>{runtime(f.duration)}</span>}
            {f.external && (
              <a className="chip" href={f.external.url} target="_blank" rel="noreferrer" title="Title, year and directors match this Wikidata record">
                ✓ Wikidata
              </a>
            )}
            <TierBadge tier={f.tier} status={f.status} progress={f.progress} />
            {f.stale && <span className="chip" title="The analyzer has improved since; this film will be re-analyzed">update queued</span>}
          </div>
          <Provenance f={f} onMatch={() => setMatching(true)} />
        </div>
        <div className="row wrap" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={() => sel.toggle(f.id)} aria-pressed={sel.has(f.id)}>
            {sel.has(f.id) ? "✓ Selected" : "Select"}
          </button>
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            Edit details
          </button>
          {f.episode == null && (
            <button type="button" className="btn ghost" onClick={() => setMatching(true)} title="Standard title, year and directors from Wikidata">
              {f.external ? "Change match" : "Find match"}
            </button>
          )}
          {f.tier !== "deep" && (
            <button type="button" className="btn" disabled={busy !== null} onClick={() => act("prio", `/films/${f.id}/prioritize`)}>
              {busy === "prio" ? "…" : "Analyze next"}
            </button>
          )}
          {f.tier && (
            <button type="button" className="btn ghost" disabled={busy !== null} title="Run deep analysis again" onClick={() => act("re", `/films/${f.id}/reanalyze?tier=deep`)}>
              {busy === "re" ? "…" : "Re-analyze"}
            </button>
          )}
          <a className="btn ghost" href={`/api/films/${f.id}/export?format=json`} download>
            JSON
          </a>
          <a className="btn ghost" href={`/api/films/${f.id}/export?format=csv`} download>
            CSV
          </a>
        </div>
      </div>

      {!f.tier && (
        <div className="empty">
          <h2>{f.status === "failed" ? "Analysis failed" : "Waiting for analysis"}</h2>
          <p>{f.error ?? "This film will appear here as soon as its survey finishes, usually within a minute of its turn."}</p>
        </div>
      )}

      {f.tier && (
        <>
          {hero && (
            <div className="hero-frame" style={{ aspectRatio: "auto", maxHeight: "none", background: "#000" }}>
              <img src={hero.url} alt={`Frame at ${clock(hero.t)}`} style={{ maxHeight: 520, objectFit: "contain" }} />
              <span className="t">{clock(hero.t)}</span>
            </div>
          )}
          {hero?.palette && hero.palette.length > 0 && <StillPalette key={hero.url} palette={hero.palette} large />}
          {f.stills.length > 0 && (
            <div className="stills" style={{ gridTemplateColumns: `repeat(${f.stills.length}, minmax(0, 1fr))` }}>
              {f.stills.map((s, i) => (
                <div className="still-cell" key={s.url}>
                  <button type="button" className={i === stillIdx ? "on" : ""} onClick={() => setStill(i)} aria-label={`Frame at ${clock(s.t)}`}>
                    <img src={s.url} alt="" loading="lazy" />
                  </button>
                  <StillPalette palette={s.palette} />
                </div>
              ))}
            </div>
          )}

          <section className="section panel">
            <header>
              <h2>Color across the film</h2>
              <span className="muted small">Each column is a moment of the film; its colors are stacked by how much of the picture they cover.</span>
              <div className="panel-actions">
                <PanelShare title={shareTitle} cards={cards} initial="color" />
              </div>
            </header>
            {series.data ? (
              <>
                <ColorTimeline series={series.data} sprite={f.sprite} height={84} hover={hover} onHover={setHover} />
                {f.cuts && f.duration && f.cuts.length > 0 && (
                  <div className="row small faint" style={{ marginTop: 2 }}>
                    <div className="grow">
                      <CutTicks cuts={f.cuts} duration={f.duration} />
                    </div>
                  </div>
                )}
                {moods.length > 0 && f.duration && (
                  <>
                    <div className="track-label">
                      <strong>Moods</strong>
                      <span className="muted small">Which recurring color mood holds the screen.</span>
                    </div>
                    <MoodStream moods={moods} duration={f.duration} sprite={f.sprite} hover={hover} onHover={setHover} />
                  </>
                )}
                {hasCuts && f.duration && (
                  <>
                    <div className="track-label">
                      <strong>Shot pacing</strong>
                      <span className="muted small">Cuts a minute, smoothed over about 90 s. Dashed line: the film's median.</span>
                      <div className="panel-actions">
                        <PanelShare title={shareTitle} cards={cards} initial="pacing" />
                      </div>
                    </div>
                    <PacingTrack cuts={f.cuts as number[]} duration={f.duration} creditsStart={f.exclusions?.credits_start} sprite={f.sprite} hover={hover} onHover={setHover} />
                  </>
                )}
                {sentences.length > 0 && (
                  <ul className="plain pace-notes">
                    {sentences.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                )}
                <div className="row wrap" style={{ marginTop: 18, marginBottom: 8 }}>
                  <div className="seg" role="group" aria-label="Measure over time">
                    {CURVE_METRICS.map((m) => (
                      <button type="button" key={m} className={metric === m ? "on" : ""} onClick={() => setMetric(m)}>
                        <MetricName metric={m} />
                      </button>
                    ))}
                  </div>
                  <select
                    className="select"
                    aria-label="More measures"
                    value={CURVE_METRICS.includes(metric) ? "" : metric}
                    onChange={(e) => e.target.value && setMetric(e.target.value)}
                  >
                    <option value="">More…</option>
                    {Object.keys(series.data.metrics)
                      .filter((k) => !CURVE_METRICS.includes(k))
                      .map((k) => (
                        <option key={k} value={k}>
                          {byKey[k]?.name ?? k}
                        </option>
                      ))}
                  </select>
                  <span className="muted small">
                    <MetricTerm metric={metric} /> over the runtime{f.cuts && f.cuts.length > 0 ? ` · ticks above mark ${f.cuts.length} detected shot changes` : ""}
                  </span>
                </div>
                <SeriesChart
                  metric={metric}
                  values={series.data.metrics[metric] ?? []}
                  duration={series.data.duration}
                  credits={series.data.credits}
                  hover={hover}
                  onHover={setHover}
                  height={200}
                />
              </>
            ) : (
              <div className="skeleton" style={{ height: 300 }} />
            )}
          </section>

          <div className="grid-2 section">
            <section className="panel">
              <h2>Palette</h2>
              <PalettePanel data={{ title: f.title, episode_title: f.episode_title, year: f.year, directors: f.directors, palette: f.palette, strip: f.strip, frame: hero?.url ?? f.still }} cards={cards} />
            </section>
            <section className="panel">
              <h2>Hue</h2>
              <div className="row" style={{ gap: 20, alignItems: "center" }}>
                <HueRing hue={f.hue} size={210} />
                <p className="muted small" style={{ maxWidth: 260 }}>
                  Share of the film's color at each hue, weighted by how saturated it is, so greys and near-blacks barely count.
                </p>
              </div>
            </section>
          </div>

          {moods.length > 0 && (
            <section className="section panel">
              <header>
                <h2>Recurring color moods</h2>
                <span className="muted small">Palettes the film keeps coming back to, and the share of the picture where each one leads.</span>
              </header>
              <MoodsPanel moods={moods} sprite={f.sprite} stills={f.stills} duration={f.duration} />
            </section>
          )}

          <section className="section">
            <div className="row" style={{ alignItems: "baseline" }}>
              <h2>Measurements</h2>
              <div className="panel-actions">
                <PanelShare title={shareTitle} cards={cards} initial="measurements" />
              </div>
            </div>
            <p className="muted small" style={{ marginBottom: 12 }}>
              Film values exclude letterbox bars, black frames and end credits. The bar shows the middle 80% of moments; hover a name for its definition.
            </p>
            <Tiles film={f} />
          </section>

          {f.vocabulary?.length > 0 && (
            <section className="section panel">
              <header>
                <h2>Color vocabulary</h2>
                <span className="muted small">The named colors this film uses, out of Chiaro's fixed 200, dark to light. The small bar under a tile shows its share.</span>
              </header>
              <VocabularyGrid cells={f.vocabulary} />
            </section>
          )}

          <div className="grid-2 section">
            <section className="panel">
              <h2>Looks most like</h2>
              <SimilarFilms id={f.id} />
            </section>
            <section className="panel">
              <h2>About this analysis</h2>
              <ul className="plain notes">
                {f.flags.map((fl) => (
                  <li key={fl}>• {FLAG_TEXT[fl] ?? fl}</li>
                ))}
                {ex && ex.credits_start != null && <li>• End credits from {clock(ex.credits_start)} are excluded ({pct(ex.credits_share)} of the samples).</li>}
                {ex && ex.black_share > 0.005 && <li>• {pct(ex.black_share)} of the samples were black frames and are excluded.</li>}
                {f.analysis && (
                  <li>
                    • {f.analysis.tier === "deep" ? "Deep" : "Survey"} analysis v{f.analysis.version}: {f.analysis.samples.toLocaleString()} moments measured in{" "}
                    {Math.round(f.analysis.elapsed_s)} s, {relativeTime(f.analysis.finished_at)}.
                  </li>
                )}
                {primary?.info && (
                  <li>
                    • Source: {primary.info.width}×{primary.info.height} {primary.info.codec}
                    {primary.info.bit_depth > 8 ? ` ${primary.info.bit_depth}-bit` : ""}
                    {primary.info.hdr ? ` ${primary.info.hdr.toUpperCase()}` : ""}, {primary.info.fps.toFixed(3).replace(/\.?0+$/, "")} fps.
                  </li>
                )}
                {primary && (
                  <li className="faint small" style={{ wordBreak: "break-all" }}>
                    {primary.path}
                  </li>
                )}
              </ul>
            </section>
          </div>
        </>
      )}
      {editing && <EditDialog film={f} onClose={() => setEditing(false)} />}
      {matching && <MatchDialog film={f} onClose={() => setMatching(false)} />}
    </>
  );
}

function MetricName({ metric }: { metric: string }) {
  const { byKey } = useMetrics();
  return <>{byKey[metric]?.name ?? metric}</>;
}

const FROM: Record<string, string> = {
  filename: "the file name",
  probe: "the file",
  folder: "the folder name",
  nfo: "an NFO file",
  online: "Wikidata",
  user: "you",
};

/** Where the title, year and director came from, and what to do if they look wrong. */
function Provenance({ f, onMatch }: { f: FilmDetail; onMatch: () => void }) {
  const by = new Map<string, string[]>();
  for (const key of ["title", "year", "directors"] as const) {
    const src = f.provenance[key];
    if (!src || (key === "year" && !f.year) || (key === "directors" && !f.directors.length)) continue;
    by.set(src, [...(by.get(src) ?? []), key === "directors" ? "director" : key]);
  }
  const parts = [...by.entries()].map(([src, keys]) => `${keys.join(" and ")} from ${FROM[src] ?? src}`);
  if (!parts.length) return null;
  const text = parts.join(", ");
  return (
    <p className="faint small provenance">
      {text.charAt(0).toUpperCase() + text.slice(1)}.{" "}
      {f.episode != null ? null : f.external ? (
        <>Checked on Wikidata.</>
      ) : (
        <>
          {f.provenance.title === "user" ? "" : "Not checked against Wikidata yet. "}
          <button type="button" className="linklike" onClick={onMatch}>
            Check it
          </button>
        </>
      )}
    </p>
  );
}
