import { useState } from "react";
import type { FilmDetail, MetricDef, Series } from "../api";
import type { Fact } from "../lib/facts";
import { drawColorCard, drawMeasurementsCard, drawPacingCard } from "../lib/chartCards";
import { pct } from "../lib/format";
import { type CardData, cardSwatches, drawPaletteCard, fileName, inkOn } from "../lib/paletteCard";
import { drawBarcodeCard, drawFramesCard, drawPersonalityCard } from "../lib/lookCards";
import { drawFactsCard, type ShareFilm } from "../lib/shareCards";
import { type ShareCardDef, ShareButton, ShareDialog, slug } from "./ShareDialog";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The film page's palette: tall swatches (click to copy the hex), names and shares, and Share. */
export function PalettePanel({ data, cards }: { data: CardData; cards: () => ShareCardDef[] }) {
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const sw = cardSwatches(data.palette, 8);
  const flash = (msg: string) => {
    setCopied(msg);
    window.setTimeout(() => setCopied(null), 1400);
  };
  if (data.palette.length === 0) return <div className="skeleton" style={{ height: 180 }} />;
  return (
    <div>
      <div className="palette-show" role="list" aria-label="Palette, darkest to lightest">
        {sw.map((s) => (
          <button
            type="button"
            key={s.hex}
            role="listitem"
            className="palette-chip"
            style={{ background: s.hex, color: inkOn(s.hex) }}
            title={`${s.name} · ${pct(s.share, 1)} of the picture · click to copy`}
            onClick={async () => (await copyText(s.hex.toUpperCase())) && flash(`${s.hex.toUpperCase()} copied`)}
          >
            <span className="tabular">{s.hex.toUpperCase()}</span>
          </button>
        ))}
      </div>
      <div className="palette-share-bar" aria-hidden>
        {[...sw]
          .sort((a, b) => b.share - a.share)
          .map((s) => (
            <span key={s.hex} style={{ background: s.hex, flexGrow: s.share }} />
          ))}
      </div>
      <div className="swatch-list">
        {sw.map((s) => (
          <div className="swatch-item" key={s.hex}>
            <span className="sw" style={{ background: s.hex }} />
            <span className="grow">
              <div>{s.name}</div>
              <div className="faint tabular">{pct(s.share, 1)} of the picture</div>
            </span>
          </div>
        ))}
      </div>
      <div className="row wrap" style={{ marginTop: 14, gap: 8 }}>
        <button type="button" className="btn primary" onClick={() => setSharing(true)}>
          Share…
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={async () => (await copyText(sw.map((s) => s.hex.toUpperCase()).join(" "))) && flash("Hex codes copied")}
        >
          Copy hex codes
        </button>
        {copied && (
          <span className="muted small" role="status">
            {copied}
          </span>
        )}
      </div>
      {sharing && <ShareDialog title={`Share ${data.title}`} cards={cards()} initial="palette" onClose={() => setSharing(false)} />}
    </div>
  );
}

export interface FilmCardsInput {
  data: CardData;
  /** The full film (with the chosen frame as `still`); carries stills, hue, measures, cuts and moods. */
  film: ShareFilm & Pick<FilmDetail, "metrics_full" | "cuts" | "moods" | "mood_bins" | "exclusions" | "tier">;
  facts: Fact[];
  /** All metric definitions, and the one for brightness, from useMetrics(). */
  metrics: MetricDef[];
  brightness?: MetricDef;
  /** The film's series (240 bins), when the page has it; the color card fetches its own otherwise. */
  series?: Series | null;
}

/** Every card a film can make, most visual first and most numeric last. The palette panel and the
 * Share buttons on the film page's other panels all offer this same list. */
export function filmCards({ data, film, facts, metrics, brightness, series }: FilmCardsInput): ShareCardDef[] {
  // The film page hands over a full FilmDetail as `film`, so hue, runtime and stills are there.
  const card: CardData = { ...data, hue: film.hue, duration: film.duration, saturation: film.metrics.saturation };
  const base = `${slug(`${data.title} ${data.year ?? ""}`)}`;
  const cards: ShareCardDef[] = [
    {
      key: "palette",
      label: "Palette",
      frame: !!data.frame,
      colors: data.palette.length,
      file: (format) => fileName(data, format),
      draw: (canvas, o) => drawPaletteCard(canvas, card, o),
    },
  ];
  if ((film.stills?.length ?? 0) >= 4)
    cards.push({
      key: "frames",
      label: "Frames",
      file: (format) => `${base}-frames-${format}.png`,
      draw: (canvas, o) => drawFramesCard(canvas, film, o),
    });
  if (film.strip.some(Boolean))
    cards.push({
      key: "barcode",
      label: "Barcode",
      file: (format) => `${base}-barcode-${format}.png`,
      draw: (canvas, o) => drawBarcodeCard(canvas, film, o),
    });
  if (Object.keys(film.metrics).length >= 3)
    cards.push({
      key: "personality",
      label: "Personality",
      frame: !!film.still,
      file: (format) => `${base}-personality-${format}.png`,
      draw: (canvas, o) => drawPersonalityCard(canvas, film, o),
    });
  if (facts.length >= 2)
    cards.push({
      key: "facts",
      label: "In numbers",
      frame: !!film.still,
      file: (format) => `${base}-in-numbers-${format}.png`,
      draw: (canvas, o) => drawFactsCard(canvas, film, facts, o),
    });
  if (metrics.some((d) => film.metrics_full[d.key]))
    cards.push({
      key: "measurements",
      label: "Measurements",
      file: (format) => `${base}-measurements-${format}.png`,
      draw: (canvas, o) => drawMeasurementsCard(canvas, film, metrics, o),
    });
  if (film.cuts && film.cuts.length > 0 && film.duration) {
    const moods = film.mood_bins && film.moods?.length ? film.moods : [];
    const pacing = { title: film.title, episode_title: film.episode_title, year: film.year, directors: film.directors, cuts: film.cuts, duration: film.duration, creditsStart: film.exclusions?.credits_start, moods, deep: film.tier === "deep" };
    cards.push({
      key: "pacing",
      label: "Shot pacing",
      file: (format) => `${base}-shot-pacing-${format}.png`,
      draw: (canvas, o) => drawPacingCard(canvas, pacing, o),
    });
  }
  if (film.strip.some(Boolean))
    cards.push({
      key: "color",
      label: "Color across the film",
      file: (format) => `${base}-color-across-the-film-${format}.png`,
      draw: (canvas, o) => drawColorCard(canvas, film, series ?? null, brightness, o),
    });
  return cards;
}

/** The Share button for a panel on the film page (put it last in a `.panel-actions` box): opens the dialog with the panel's own card
 * ticked and the film's other cards ready to tick. */
export function PanelShare({ title, cards, initial }: { title: string; cards: () => ShareCardDef[]; initial: string }) {
  return <ShareButton title={title} cards={cards} initial={initial} />;
}
