// The compact color strip: one dominant color per slice of runtime, drawn as a hard-stop gradient
// (one element per card, so a 2,000-film grid stays cheap).

export function stripGradient(colors: (string | null)[]): string {
  if (colors.length === 0) return "var(--surface-3)";
  const n = colors.length;
  const stops = colors.map((c, i) => {
    const color = c ?? "transparent";
    return `${color} ${((i / n) * 100).toFixed(3)}% ${(((i + 1) / n) * 100).toFixed(3)}%`;
  });
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

export function Strip({
  colors,
  height = 10,
  radius = 0,
  className,
  title,
}: {
  colors: (string | null)[];
  height?: number;
  radius?: number;
  className?: string;
  title?: string;
}) {
  return (
    <div
      className={className}
      title={title}
      role="img"
      aria-label={title ?? "Color strip across the runtime"}
      style={{ height, borderRadius: radius, background: stripGradient(colors) }}
    />
  );
}
