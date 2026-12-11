import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface TipState {
  x: number; // client coordinates of the pointer
  y: number;
  content: ReactNode;
}

/** A pointer-following tooltip that stays inside the viewport. */
export function Tooltip({ tip, className }: { tip: TipState | null; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!tip || !ref.current) {
      setPos(null);
      return;
    }
    const { width, height } = ref.current.getBoundingClientRect();
    const pad = 12;
    let left = tip.x + pad;
    let top = tip.y + pad;
    if (left + width > window.innerWidth - 8) left = tip.x - width - pad;
    if (top + height > window.innerHeight - 8) top = tip.y - height - pad;
    setPos({ left: Math.max(8, left), top: Math.max(8, top) });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={ref}
      className={`tooltip ${className ?? ""}`}
      role="tooltip"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
    >
      {tip.content}
    </div>,
    document.body,
  );
}

export function TipRow({ label, value, swatch }: { label: ReactNode; value: ReactNode; swatch?: string }) {
  return (
    <div className="tt-row">
      <span className="row" style={{ gap: 6 }}>
        {swatch && <span style={{ width: 9, height: 9, borderRadius: 2, background: swatch, display: "inline-block" }} />}
        <span className="muted">{label}</span>
      </span>
      <span>{value}</span>
    </div>
  );
}
