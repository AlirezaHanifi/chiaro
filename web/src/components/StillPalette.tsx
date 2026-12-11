import { useState } from "react";
import type { MoodSwatch } from "../api";
import { copyText } from "../lib/clipboard";
import { pct } from "../lib/format";

/**
 * The colors of a stretch of film as a proportional bar. The thin form sits under a still; the large
 * form (under the hero frame) names the swatch you point at, and clicking one copies its hex.
 */
export function StillPalette({ palette, large = false }: { palette?: MoodSwatch[]; large?: boolean }) {
  const [on, setOn] = useState<MoodSwatch | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  if (!palette || palette.length === 0) return null;
  const total = palette.reduce((s, p) => s + p.share, 0) || 1;
  if (!large) {
    return (
      <div className="pbar" aria-hidden>
        {palette.map((p) => (
          <span key={p.hex} style={{ flexGrow: p.share / total, background: p.hex }} title={`${p.name} ${p.hex}`} />
        ))}
      </div>
    );
  }
  const shown = on ?? null;
  return (
    <div className="pbar-large">
      <div className="pbar big" role="group" aria-label="Colors of this frame's stretch of the film">
        {palette.map((p) => (
          <button
            type="button"
            key={p.hex}
            style={{ flexGrow: p.share / total, background: p.hex }}
            aria-label={`${p.name}, ${p.hex}, ${pct(p.share)}. Copy hex`}
            onMouseEnter={() => setOn(p)}
            onMouseLeave={() => setOn(null)}
            onFocus={() => setOn(p)}
            onBlur={() => setOn(null)}
            onClick={async () => {
              if (await copyText(p.hex)) {
                setCopied(p.hex);
                window.setTimeout(() => setCopied((c) => (c === p.hex ? null : c)), 1400);
              }
            }}
          />
        ))}
      </div>
      <div className="pbar-note small" aria-live="polite">
        {copied ? (
          <span>Copied {copied}</span>
        ) : shown ? (
          <span>
            <span className="swatch-dot" style={{ background: shown.hex }} /> {shown.name} <span className="faint tabular">{shown.hex} · {pct(shown.share)}</span>
          </span>
        ) : (
          <span className="faint">Colors of this stretch of the film. Click one to copy its hex.</span>
        )}
      </div>
    </div>
  );
}
