import { useState } from "react";
import type { Swatch } from "../api";
import { pct } from "../lib/format";
import { Tooltip, type TipState } from "./Tooltip";

/** Film colors sized by share of the picture, with names on hover and an optional legend list. */
export function PaletteBar({ palette, height = 44, list = false }: { palette: Swatch[]; height?: number; list?: boolean }) {
  const [tip, setTip] = useState<TipState | null>(null);
  if (palette.length === 0) return <div className="palette-bar skeleton" style={{ height }} />;
  return (
    <div>
      <div className="palette-bar" style={{ height }} role="list" aria-label="Palette">
        {palette.map((s) => (
          <div
            key={s.hex}
            role="listitem"
            aria-label={`${s.name}, ${pct(s.share)}`}
            style={{ background: s.hex, flexGrow: s.share, flexBasis: 0 }}
            onMouseMove={(e) =>
              setTip({
                x: e.clientX,
                y: e.clientY,
                content: (
                  <>
                    <div className="tt-title">{s.name}</div>
                    <div className="tt-row">
                      <span className="muted">{s.hex}</span>
                      <span>{pct(s.share, 1)} of the picture</span>
                    </div>
                  </>
                ),
              })
            }
            onMouseLeave={() => setTip(null)}
          />
        ))}
      </div>
      {list && (
        <div className="swatch-list">
          {palette.map((s) => (
            <div className="swatch-item" key={s.hex}>
              <span className="sw" style={{ background: s.hex }} />
              <span className="grow">
                <div>{s.name}</div>
                <div className="faint tabular">
                  {s.hex} · {pct(s.share, 1)}
                </div>
              </span>
            </div>
          ))}
        </div>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

export function PaletteDots({ palette, max = 6 }: { palette: Swatch[]; max?: number }) {
  return (
    <span className="palette-dots" aria-hidden>
      {palette.slice(0, max).map((s) => (
        <span key={s.hex} style={{ background: s.hex }} />
      ))}
    </span>
  );
}
