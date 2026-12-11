import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { type FilmDetail, useApi } from "../api";
import { type CardFormat, type CardTheme, drawPaletteCard, FORMATS } from "../lib/paletteCard";

/** A film's palette card alone on the page, at its real size: `/films/12/card?format=story&theme=light`.
 * Handy to screenshot, print or open on a phone. Same drawing as the share dialog. */
export function CardView() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const film = useApi<FilmDetail>(`/films/${id}`);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const format = (params.get("format") as CardFormat) in FORMATS ? (params.get("format") as CardFormat) : "post";
  const theme: CardTheme = params.get("theme") === "light" ? "light" : "dark";
  const f = film.data;

  useEffect(() => {
    if (!f || !canvas.current) return;
    const still = f.stills[Number(params.get("still") ?? Math.floor(f.stills.length / 2))];
    const frame = params.get("frame") === "0" ? null : (still?.url ?? f.still);
    const n = Math.min(Number(params.get("colors") ?? 6), f.palette.length);
    void drawPaletteCard(
      canvas.current,
      { title: f.title, year: f.year, directors: f.directors, palette: f.palette, strip: f.strip, frame, hue: f.hue, duration: f.duration, saturation: f.metrics.saturation },
      { format, theme, withFrame: !!frame, swatches: n },
    ).then(() => setReady(true));
  }, [f, format, theme, params]);

  const { w, h } = FORMATS[format];
  return (
    <main style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#000" }}>
      {film.error && <p className="error">{String(film.error)}</p>}
      <canvas
        ref={canvas}
        data-ready={ready || undefined}
        aria-label={f ? `Palette card for ${f.title}` : "Palette card"}
        style={{ width: `min(100vw, ${w}px, calc(100vh * ${w / h}))`, height: "auto", display: "block" }}
      />
    </main>
  );
}
