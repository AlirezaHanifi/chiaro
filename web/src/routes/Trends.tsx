import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { type MetricDef, type Trends, useApi, useMetrics } from "../api";
import { MetricSelect, MetricTerm } from "../components/MetricTerm";
import { type ShareCardDef, ShareButton, slug } from "../components/ShareDialog";
import { Tooltip, type TipState } from "../components/Tooltip";
import { useWidth } from "../components/useWidth";
import { seriesVar } from "../lib/color";
import { metricValue, unitLabel } from "../lib/format";
import {
  type ColorBy,
  COLOR_BYS,
  categorize,
  type Dot,
  dotHref,
  dotsOf,
  fitFor,
  fitSegment,
  fitSentence,
  isClear,
  MIN_POINTS,
  pickDefaultX,
  pickLabels,
  plotDomains,
  yearTicks,
} from "../lib/patterns";
import { linear, ticks } from "../lib/scale";
import { drawPatternsCard } from "../lib/trendCards";

const compact = (def: MetricDef | undefined, v: number) => metricValue(def, v).replace(/\.0(%?)$/, "$1");

interface ChartProps {
  data: Trends;
  dots: Dot[];
  fit: ReturnType<typeof fitFor>;
  y: string;
  yDef: MetricDef | undefined;
  x: string;
  xDef: MetricDef | undefined;
  colorBy: ColorBy;
  perShow: boolean;
}

function PatternsChart({ data, dots, fit, y, yDef, x, xDef, colorBy, perShow }: ChartProps) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const navigate = useNavigate();
  const isYear = x === "year";
  const height = 420;
  const m = { l: 52, r: 16, t: 24, b: 46 };
  const w = Math.max(50, width - m.l - m.r);
  const h = height - m.t - m.b;
  const dom = plotDomains(dots, { xIsYear: isYear, ySigned: !!yDef?.signed, xSigned: !!xDef?.signed });
  const sx = linear(dom.x, [0, w]);
  const sy = linear(dom.y, [h, 0]);
  const at = (v: number) => sx(isYear ? v + 0.5 : v);
  const { slot, names } = useMemo(() => categorize(dots, colorBy), [dots, colorBy]);
  const clear = isClear(fit);
  const seg = clear && fit ? fitSegment(fit, dots.map((d) => d.x)) : null;
  const xTicks = isYear ? yearTicks(dom.x[0], dom.x[1], Math.max(2, Math.floor(w / 70))) : ticks(dom.x[0], dom.x[1], Math.max(2, Math.floor(w / 90)));
  const yName = yDef?.name ?? y;
  const xName = isYear ? "Release year" : (xDef?.name ?? x);
  const xUnit = !isYear && xDef ? unitLabel(xDef) : "";
  const yUnit = yDef ? unitLabel(yDef) : "";
  const r = dots.length > 150 ? 3.5 : 5;
  const colorOf = (i: number) => {
    const s = slot[i];
    return s != null ? seriesVar(s) : colorBy === "none" ? "var(--ink)" : "var(--other)";
  };
  // Neutral dots first, so the colored ones stay on top.
  const order = dots.map((_, i) => i).sort((a, b) => Number(slot[a] != null) - Number(slot[b] != null));
  const labelled = useMemo(() => {
    if (!perShow) return new Set<number>();
    const cands = dots.map((d, i) => ({ i, x: sx(isYear ? d.x + 0.5 : d.x), y: sy(d.value), text: d.title.length > 22 ? `${d.title.slice(0, 21)}…` : d.title }));
    return new Set(pickLabels(cands, w, h, 6, 13, r + 1));
  }, [dots, perShow, w, h, dom.x[0], dom.x[1], dom.y[0], dom.y[1]]);

  const tipFor = (d: Dot) => (
    <>
      <div className="tt-title">{d.title}</div>
      {d.isShow ? (
        <div className="faint small">{d.n === 1 ? "1 episode" : `${d.n} episodes, middle value of each`}</div>
      ) : (
        d.episodeTitle && <div className="faint small">{d.episodeTitle}</div>
      )}
      <div className="tt-row">
        <span className="muted">{yName}</span>
        <span>
          {metricValue(yDef, d.value)} {yUnit}
        </span>
      </div>
      <div className="tt-row">
        <span className="muted">{xName}</span>
        <span>
          {isYear ? Math.round(d.x) : metricValue(xDef, d.x)} {xUnit}
        </span>
      </div>
      {!isYear && d.year != null && (
        <div className="tt-row">
          <span className="muted">Year</span>
          <span>{d.year}</span>
        </div>
      )}
      {d.directors.length > 0 && (
        <div className="tt-row">
          <span className="muted">Director</span>
          <span>{d.directors.slice(0, 2).join(", ")}</span>
        </div>
      )}
      <div className="faint small" style={{ marginTop: 4 }}>
        Click to open {d.isShow && d.groupId != null ? "the show" : "the film"}
      </div>
    </>
  );

  return (
    <div className="chart" ref={wrap}>
      <svg width={width} height={height} role="img" aria-label={`${yName} against ${xName.toLowerCase()}, one dot per ${perShow ? "show" : "title"}`}>
        <g transform={`translate(${m.l},${m.t})`}>
          <g className="grid">
            {ticks(dom.y[0], dom.y[1], 5).map((t) => (
              <g key={t}>
                <line x1={0} x2={w} y1={sy(t)} y2={sy(t)} />
                <text x={-8} y={sy(t)} dy="0.32em" textAnchor="end">
                  {compact(yDef, t)}
                </text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={t} x={sx(t)} y={h + 18} textAnchor="middle">
                {isYear ? t : compact(xDef, t)}
              </text>
            ))}
          </g>
          <line className="baseline" x1={0} x2={w} y1={h} y2={h} />
          <text x={-m.l + 4} y={-10} textAnchor="start">
            {yName}
            {yUnit ? `, ${yUnit}` : ""}
          </text>
          <text x={w} y={h + 38} textAnchor="end">
            {xName}
            {xUnit ? `, ${xUnit}` : ""}
          </text>
          {isYear &&
            data.decades.map((d) => {
              // A decade the year axis only partly covers is cut at the plot's edges.
              const x0 = Math.max(0, sx(d.decade)) + 1;
              const x1 = Math.min(w, sx(d.decade + 10)) - 1;
              if (x1 <= x0) return null;
              return (
              <g
                key={d.decade}
                onMouseMove={(e) =>
                  setTip({
                    x: e.clientX,
                    y: e.clientY,
                    content: (
                      <>
                        <div className="tt-title">The {d.decade}s</div>
                        <div className="tt-row">
                          <span className="muted">Median title</span>
                          <span>{metricValue(yDef, d.median)}</span>
                        </div>
                        <div className="tt-row">
                          <span className="muted">Middle half</span>
                          <span>
                            {metricValue(yDef, d.p25)} to {metricValue(yDef, d.p75)}
                          </span>
                        </div>
                        <div className="tt-row">
                          <span className="muted">Titles</span>
                          <span>{d.n}</span>
                        </div>
                      </>
                    ),
                  })
                }
                onMouseLeave={() => setTip(null)}
              >
                <rect x={x0} y={sy(d.p75)} width={x1 - x0} height={Math.max(1, sy(d.p25) - sy(d.p75))} rx={4} fill="var(--ink-2)" opacity={0.12} />
                <line x1={x0} x2={x1} y1={sy(d.median)} y2={sy(d.median)} stroke="var(--ink-2)" strokeWidth={2} strokeLinecap="round" />
              </g>
              );
            })}
          {seg && (
            <line x1={at(seg[0][0])} y1={sy(seg[0][1])} x2={at(seg[1][0])} y2={sy(seg[1][1])} stroke="var(--ink)" strokeWidth={1.75} strokeDasharray="6 4" pointerEvents="none" />
          )}
          {order.map((i) => {
            const d = dots[i] as Dot;
            const cx = at(d.x);
            const cy = sy(d.value);
            return (
              <g
                key={d.key}
                className="pat-dot"
                role="link"
                tabIndex={dots.length <= 150 ? 0 : -1}
                aria-label={`${d.title}: ${yName} ${metricValue(yDef, d.value)} ${yUnit}`}
                onClick={() => navigate(dotHref(d))}
                onKeyDown={(e) => e.key === "Enter" && navigate(dotHref(d))}
                onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, content: tipFor(d) })}
                onMouseLeave={() => setTip(null)}
                onFocus={(e) => {
                  const b = e.currentTarget.getBoundingClientRect();
                  setTip({ x: b.right, y: b.top, content: tipFor(d) });
                }}
                onBlur={() => setTip(null)}
              >
                <circle cx={cx} cy={cy} r={r + 5} fill="transparent" />
                <circle className="vis" cx={cx} cy={cy} r={d.isShow ? r + 1.5 : r} fill={colorOf(i)} fillOpacity={slot[i] != null ? 0.9 : colorBy === "none" ? 0.75 : 0.6} stroke="var(--surface-1)" strokeWidth={1.5} />
              </g>
            );
          })}
          {perShow &&
            [...labelled].map((i) => {
              const d = dots[i] as Dot;
              const flip = at(d.x) + r + 5 + d.title.length * 6 > w;
              return (
                <text key={d.key} x={at(d.x) + (flip ? -r - 5 : r + 5)} y={sy(d.value)} dy="0.32em" textAnchor={flip ? "end" : "start"} pointerEvents="none" style={{ fill: "var(--ink)" }}>
                  {d.title.length > 22 ? `${d.title.slice(0, 21)}…` : d.title}
                </text>
              );
            })}
        </g>
      </svg>
      <div className="legend" style={{ marginLeft: m.l }}>
        {colorBy === "none" ? (
          <span className="key">
            <svg width="10" height="10" aria-hidden>
              <circle cx="5" cy="5" r="4" fill="var(--ink)" fillOpacity="0.75" />
            </svg>
            {perShow ? "a show" : "a title"}
          </span>
        ) : (
          <>
            {names.map((n, i) => (
              <span className="key" key={n}>
                <svg width="10" height="10" aria-hidden>
                  <circle cx="5" cy="5" r="4" fill={seriesVar(i)} />
                </svg>
                {n}
              </span>
            ))}
            {slot.some((s) => s == null) && (
              <span className="key">
                <svg width="10" height="10" aria-hidden>
                  <circle cx="5" cy="5" r="4" fill="var(--other)" fillOpacity="0.6" />
                </svg>
                other
              </span>
            )}
          </>
        )}
        {clear && (
          <span className="key">
            <svg width="18" height="10" aria-hidden>
              <line x1="0" y1="5" x2="18" y2="5" stroke="var(--ink)" strokeWidth="1.75" strokeDasharray="4 3" />
            </svg>
            trend line
          </span>
        )}
        {isYear && data.decades.length > 0 && (
          <span className="key">
            <span className="line" style={{ background: "var(--ink-2)" }} />
            decade median, with the middle half shaded
          </span>
        )}
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}

export function TrendsView() {
  const [params, setParams] = useSearchParams();
  const { list, byKey } = useMetrics();
  const keys = useMemo(() => list.map((m) => m.key), [list]);
  const y = params.get("metric") ?? "brightness";
  const yDef = byKey[y];
  const xParam = params.get("x");
  const explicitX = xParam && xParam !== y && (xParam === "year" || byKey[xParam]) ? xParam : null;
  const colorBy: ColorBy = (COLOR_BYS.find((c) => c.key === params.get("color"))?.key ?? "none") as ColorBy;
  const perShow = params.get("shows") === "1";

  const update = (fn: (p: URLSearchParams) => void) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        fn(p);
        return p;
      },
      { replace: true },
    );

  // Start on release year; when the titles span under five years (one season, say), a second query
  // starts on a measure instead so the chart says something right away.
  const first = useApi<Trends>(`/trends?metric=${y}&x=${explicitX ?? "year"}`);
  const auto = !explicitX && first.data && keys.length ? pickDefaultX(first.data.points.map((p) => p.year), keys, y) : "year";
  const needAuto = !explicitX && auto !== "year";
  const second = useApi<Trends>(needAuto ? `/trends?metric=${y}&x=${auto}` : null);
  const x = explicitX ?? auto;
  const data = needAuto ? second.data : first.data;
  const xDef = x === "year" ? undefined : byKey[x];

  const dots = useMemo(() => dotsOf(data?.points ?? [], perShow), [data, perShow]);
  const fit = data ? fitFor(data, dots, perShow) : null;
  const unit = perShow ? "shows" : "titles";
  const sentence = fitSentence({ y, yDef, x, xDef, fit, unit });
  const xName = x === "year" ? "release year" : (xDef?.name.toLowerCase() ?? x);

  const cards = (): ShareCardDef[] => [
    {
      key: "patterns",
      label: "Patterns",
      file: (f) => `patterns-${slug(yDef?.name ?? y)}-by-${slug(xName)}-${f}.png`,
      draw: (canvas, o) => drawPatternsCard(canvas, { dots, y, yDef, x, xDef, fit, colorBy, perShow, decades: data?.decades ?? [] }, o),
    },
  ];

  const loading = !data;
  const tooFew = !!data && dots.length < MIN_POINTS;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Patterns</h1>
          <p className="sub">Plot one measure against release year or another measure, and see whether the titles in your library line up.</p>
        </div>
      </div>
      <div className="toolbar" role="group" aria-label="Chart options">
        <label className="ctl">
          <span className="faint small">Measure</span>
          <MetricSelect
            value={y}
            label="Measure (vertical)"
            onChange={(k) =>
              update((p) => {
                p.set("metric", k);
                if (p.get("x") === k) p.delete("x");
              })
            }
          />
        </label>
        <label className="ctl">
          <span className="faint small">against</span>
          <select className="select" aria-label="Horizontal axis" value={x} onChange={(e) => update((p) => p.set("x", e.target.value))}>
            <option value="year">Release year</option>
            <optgroup label="Measure">
              {list
                .filter((m) => m.key !== y)
                .map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.name}
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
        <span className="ctl">
          <span className="faint small">Color by</span>
          <span className="seg" role="group" aria-label="Color by">
            {COLOR_BYS.map((c) => (
              <button type="button" key={c.key} className={c.key === colorBy ? "on" : ""} aria-pressed={c.key === colorBy} onClick={() => update((p) => (c.key === "none" ? p.delete("color") : p.set("color", c.key)))}>
                {c.label}
              </button>
            ))}
          </span>
        </span>
        <label className="check inline-check">
          <input type="checkbox" checked={perShow} onChange={(e) => update((p) => (e.target.checked ? p.set("shows", "1") : p.delete("shows")))} /> One dot per show
        </label>
      </div>
      {loading && <p className="muted">Loading…</p>}
      {tooFew && (
        <div className="empty">
          <h2>Not enough to plot yet</h2>
          <p>
            Patterns need at least {MIN_POINTS} analyzed {perShow ? "shows or titles" : "titles"} to compare. Analyze more of your library{perShow ? ", or turn off “One dot per show” to plot every episode" : ""} and come back.
          </p>
        </div>
      )}
      {data && !tooFew && (
        <section className="panel">
          <header>
            <h2>
              <MetricTerm metric={y} /> by {x === "year" ? "release year" : <MetricTerm metric={x} />}
            </h2>
            <span className="muted small">{yDef?.direction}</span>
            <div className="panel-actions">
              <ShareButton title="Share this pattern" cards={cards} />
            </div>
          </header>
          {sentence && <p className="pat-sentence">{sentence}</p>}
          <PatternsChart data={data} dots={dots} fit={fit} y={y} yDef={yDef} x={x} xDef={xDef} colorBy={colorBy} perShow={perShow} />
        </section>
      )}
    </>
  );
}
