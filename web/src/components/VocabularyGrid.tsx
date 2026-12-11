import { useState } from "react";
import type { VocabularyUse } from "../api";
import { copyText } from "../lib/clipboard";
import { pct } from "../lib/format";
import { Tooltip, type TipState } from "./Tooltip";

/** The named colors a film uses, dark to light. A small bar under each tile shows its share. */
export function VocabularyGrid({ cells }: { cells: VocabularyUse[] }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const max = Math.max(...cells.map((c) => c.share), 0.001);
  return (
    <>
      <div className="vocab-note small" aria-live="polite">
        {copied ? <span>Copied {copied}</span> : <span className="faint">Click a tile to copy its hex.</span>}
      </div>
      <div className="vocab-grid">
        {cells.map((c) => (
          <button
            type="button"
            key={c.cell}
            className="vocab-tile"
            aria-label={`${c.name}, ${c.hex}, ${pct(c.share, 1)} of the picture. Copy hex`}
            onMouseMove={(e) =>
              setTip({
                x: e.clientX,
                y: e.clientY,
                content: (
                  <div className="stack" style={{ gap: 4 }}>
                    <div className="tt-row">
                      <span className="row" style={{ gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: c.hex }} />
                        <strong>{c.name}</strong>
                      </span>
                    </div>
                    <div className="tt-row">
                      <span className="muted tabular">{c.hex}</span>
                      <span className="muted">{pct(c.share, 1)} of the picture</span>
                    </div>
                  </div>
                ),
              })
            }
            onMouseLeave={() => setTip(null)}
            onClick={async () => {
              if (await copyText(c.hex)) {
                setCopied(c.hex);
                window.setTimeout(() => setCopied((x) => (x === c.hex ? null : x)), 1400);
              }
            }}
          >
            <span className="vocab-sw" style={{ background: c.hex }} />
            <span className="vocab-bar">
              <span style={{ width: `${Math.max(6, (c.share / max) * 100)}%` }} />
            </span>
          </button>
        ))}
      </div>
      <Tooltip tip={tip} />
    </>
  );
}
