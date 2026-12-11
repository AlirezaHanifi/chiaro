import { useState } from "react";
import { useMetrics } from "../api";
import { Tooltip, type TipState } from "./Tooltip";

/** A metric name that explains itself on hover or focus (FR-038). */
export function MetricTerm({ metric, short = false }: { metric: string; short?: boolean }) {
  const { byKey } = useMetrics();
  const def = byKey[metric];
  const [tip, setTip] = useState<TipState | null>(null);
  if (!def) return <span>{metric}</span>;
  const content = (
    <>
      <div className="tt-title">{def.name}</div>
      <p>{def.short}</p>
      <p className="muted" style={{ marginTop: 6 }}>
        {def.definition}
      </p>
      <p style={{ marginTop: 6 }}>
        {def.direction}
        {def.unit && def.unit !== "%" ? ` Unit: ${def.unit}.` : ""}
        {def.tier === "deep" ? " Needs deep analysis." : ""}
      </p>
    </>
  );
  return (
    <>
      <span
        className="term"
        tabIndex={0}
        onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, content })}
        onMouseLeave={() => setTip(null)}
        onFocus={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setTip({ x: r.left, y: r.bottom, content });
        }}
        onBlur={() => setTip(null)}
      >
        {short ? def.name.replace("Median ", "") : def.name}
      </span>
      <Tooltip tip={tip} />
    </>
  );
}

export function MetricSelect({
  value,
  onChange,
  include,
  label = "Measure",
}: {
  value: string;
  onChange: (key: string) => void;
  include?: (key: string) => boolean;
  label?: string;
}) {
  const { list } = useMetrics();
  return (
    <select className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {list
        .filter((m) => !include || include(m.key))
        .map((m) => (
          <option key={m.key} value={m.key}>
            {m.name}
          </option>
        ))}
    </select>
  );
}
