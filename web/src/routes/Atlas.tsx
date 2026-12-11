import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type Atlas, type AtlasPoint, useApi, useMetrics } from "../api";
import { axisEnds, type ColorBy, pointHref, StyleMap } from "../components/StyleMap";

const yearOf = (p: AtlasPoint) => (p.year ? ` (${p.year})` : "");

function PointLink({ p }: { p: AtlasPoint }) {
  return (
    <Link to={pointHref(p)}>
      {p.label}
      {yearOf(p)}
    </Link>
  );
}

function Reading({ atlas }: { atlas: Atlas }) {
  const { byKey } = useMetrics();
  const xs = axisEnds(atlas.axes.x, byKey);
  const ys = axisEnds(atlas.axes.y, byKey);
  const index = new globalThis.Map(atlas.points.map((p) => [p.key, p]));
  const odd = atlas.points.reduce<AtlasPoint | null>((a, p) => (!a || p.distinctiveness > a.distinctiveness ? p : a), null);
  const oddNear = odd ? index.get(odd.nearest[0]?.key ?? "") : undefined;
  let twin: { a: AtlasPoint; b: AtlasPoint; sim: number } | null = null;
  for (const p of atlas.points) {
    const nb = p.nearest[0];
    const q = nb ? index.get(nb.key) : undefined;
    if (q && (!twin || nb!.similarity > twin.sim)) twin = { a: p, b: q, sim: nb!.similarity };
  }
  return (
    <section className="panel reading">
      <h2>How to read it</h2>
      <ul className="plain stack" style={{ gap: 8 }}>
        <li>
          <strong>One dot per title.</strong> A film is a dot. A TV series is one larger, ringed dot: the average look of its episodes.
        </li>
        <li>
          <strong>Close together = similar look.</strong> Position comes from colors, light and contrast, not from story or genre.
        </li>
        {xs && (
          <li>
            <strong>Left to right:</strong> {xs.lo} → {xs.hi}.
          </li>
        )}
        {ys && (
          <li>
            <strong>Bottom to top:</strong> {ys.lo} → {ys.hi}.
          </li>
        )}
        {odd && (
          <li>
            <strong>Odd one out:</strong> <PointLink p={odd} />
            {oddNear ? `, nearest is ${oddNear.label} at only ${Math.round(odd.nearest[0]!.similarity)}/100.` : "."}
          </li>
        )}
        {twin && (
          <li>
            <strong>Closest look-alikes:</strong> <PointLink p={twin.a} /> and <PointLink p={twin.b} /> ({Math.round(twin.sim)}/100).
          </li>
        )}
      </ul>
    </section>
  );
}

function DistinctList({ title, entries, note, atlas }: { title: string; entries: AtlasPoint[]; note: string; atlas: Atlas }) {
  const index = new globalThis.Map(atlas.points.map((p) => [p.key, p]));
  return (
    <section className="panel">
      <h2>{title}</h2>
      <p className="faint small" style={{ marginBottom: 8 }}>
        {note}
      </p>
      <ul className="plain stack" style={{ gap: 6 }}>
        {entries.map((p) => {
          const nb = p.nearest[0];
          const q = nb ? index.get(nb.key) : undefined;
          return (
            <li key={p.key} className="row" style={{ alignItems: "flex-start" }}>
              <span className="score" style={{ width: 28 }}>
                {Math.round(p.distinctiveness)}
              </span>
              <span className="grow">
                <PointLink p={p} />
                {p.kind === "series" && <span className="faint small"> · series</span>}
                {q && nb && (
                  <div className="faint small">
                    closest: {q.label} ({Math.round(nb.similarity)})
                  </div>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function AtlasView() {
  const [params, setParams] = useSearchParams();
  const colorBy = (params.get("color") as ColorBy) || "film";
  const atlas = useApi<Atlas>("/atlas");
  const { byKey } = useMetrics();
  const data = atlas.data;
  const showEpisodes = (params.get("episodes") ?? (data?.layout === "episodes" ? "1" : "0")) === "1";
  const setEpisodes = (on: boolean) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set("episodes", on ? "1" : "0");
        return next;
      },
      { replace: true },
    );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const shown = data ? data.points.filter((p) => expanded.has(p.key)) : [];
  const ranked = data ? [...data.points].sort((a, b) => b.distinctiveness - a.distinctiveness) : [];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Style map</h1>
          <p className="sub">
            Every film and TV series as one dot, laid out by how it looks: the closer two dots are, the more alike their colors, light and contrast. Hover to see
            the closest looks; click a film to open it.
          </p>
        </div>
        <span className="spacer" />
        <div className="row" style={{ gap: 8 }}>
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={showEpisodes} onChange={(e) => setEpisodes(e.target.checked)} />
            Show episodes
          </label>
          <span className="muted small">Color by</span>
          <div className="seg" role="group" aria-label="Color by">
            {(["film", "decade", "director", "franchise"] as ColorBy[]).map((c) => (
              <button type="button" key={c} className={colorBy === c ? "on" : ""} onClick={() =>
                  setParams(
                    (p) => {
                      const next = new URLSearchParams(p);
                      if (c === "film") next.delete("color");
                      else next.set("color", c);
                      return next;
                    },
                    { replace: true },
                  )
                }>
                {c === "film" ? "Title colors" : c[0]!.toUpperCase() + c.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {atlas.isLoading && <div className="skeleton" style={{ height: 520 }} />}
      {data && data.items < 3 && (
        <div className="empty">
          <h2>Not enough titles yet</h2>
          <p>The style map needs at least three analyzed films or episodes. {data.items} so far.</p>
        </div>
      )}
      {data && data.items >= 3 && (
        <div className="atlas-layout">
          <div>
            <StyleMap atlas={data} colorBy={colorBy} byKey={byKey} expanded={expanded} onToggle={toggle} showEpisodes={showEpisodes} />
            {data.layout === "episodes" && (
              <p className="muted small" style={{ marginTop: 8 }}>
                With only {data.count} title{data.count === 1 ? "" : "s"}, the map places every episode, and each series dot sits in the middle of its episodes.
              </p>
            )}
            {shown.length > 0 && (
              <div className="atlas-bar">
                {shown.map((p) => (
                  <span key={p.key} className="row" style={{ gap: 8 }}>
                    <strong>{p.label}</strong>
                    <span className="muted">{p.episodes} episodes shown</span>
                    {p.group_id != null && <Link to={pointHref(p)}>Open series</Link>}
                    <button type="button" className="btn small ghost" onClick={() => toggle(p.key)}>
                      Hide episodes
                    </button>
                  </span>
                ))}
              </div>
            )}
            <p className="faint small" style={{ marginTop: 10 }}>
              Distances come from each title's palette, tonal and color measures and brightness arc (a series uses the average of its episodes). The axes are the two
              strongest directions of difference in your collection, so they change as it grows. Ctrl or Cmd plus scroll, or the + and − buttons, to zoom; drag to move.
            </p>
          </div>
          <div className="stack" style={{ gap: 16 }}>
            <Reading atlas={data} />
            <DistinctList atlas={data} title="Most distinctive" entries={ranked.slice(0, 6)} note="Furthest from their ten nearest neighbours." />
            <DistinctList atlas={data} title="Most typical" entries={ranked.slice(-6).reverse()} note="Closest to the titles around them." />
          </div>
        </div>
      )}
    </>
  );
}
