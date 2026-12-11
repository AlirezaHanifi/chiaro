import type { Mood, Sprite, Still } from "../api";
import { clock } from "../lib/format";
import { moodColor } from "./MoodStream";
import { spriteStyle } from "./SpriteFrame";

function Spark({ mood }: { mood: Mood }) {
  const n = mood.series.length;
  const w = 200;
  const h = 28;
  const pts = mood.series.map((v, i) => `${((i + 0.5) / n) * w},${h - v * (h - 2)}`).join("L");
  const d = `M0,${h}L${pts}L${w},${h}Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={h} role="img" aria-label={`Where ${mood.name} appears across the runtime`} style={{ display: "block" }}>
      <rect x={0} y={h - 1} width={w} height={1} fill="var(--axis)" />
      <path d={d} fill={moodColor(mood)} stroke="var(--ink-3)" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function shareText(share: number): string {
  return share < 1 ? "Under 1%" : `${Math.round(share)}%`;
}

/** One card per recurring color mood: palette, name, share, a frame at its peak, where it appears. */
export function MoodsPanel({ moods, sprite, stills, duration }: { moods: Mood[]; sprite: Sprite | null; stills: Still[]; duration: number | null }) {
  return (
    <div className="mood-grid">
      {moods.map((m, i) => {
        const near = stills.length ? stills.reduce((a, b) => (Math.abs(b.t - m.peak) < Math.abs(a.t - m.peak) ? b : a)) : null;
        return (
          <article className="mood-card" key={`${m.name}-${i}`}>
            {sprite ? (
              <div className="mood-frame" style={spriteStyle(sprite, m.peak)} role="img" aria-label={`Frame at ${clock(m.peak)}`} />
            ) : near ? (
              <img className="mood-frame" src={near.url} alt="" loading="lazy" />
            ) : null}
            <div className="mood-sw" aria-hidden>
              {m.palette.map((p) => (
                <span key={p.hex} style={{ flexGrow: p.share || 1, background: p.hex }} title={`${p.name} ${p.hex}`} />
              ))}
            </div>
            <h3>{m.name}</h3>
            <div className="small muted">
              {shareText(m.share)} of the film{duration ? `, strongest at ${clock(m.peak)}` : ""}
            </div>
            <Spark mood={m} />
          </article>
        );
      })}
    </div>
  );
}
