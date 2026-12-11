/** Shareable cards beyond the palette: a film in numbers, a group or series, a comparison.
 * Same canvas toolkit and look as the palette card (lib/paletteCard.ts). */
import type { Swatch } from "../api";
import type { Fact } from "./facts";
import { cardHeading, episodeOf } from "./format";
import {
  type CardFormat,
  type CardTheme,
  cardSwatches,
  drawFit,
  drawFooter,
  fitBox,
  FONT,
  FORMATS,
  loadImage,
  roundRect,
  type Theme,
  THEMES,
  wrap,
} from "./paletteCard";

export interface ShareFilm {
  id: number;
  title: string;
  year: number | null;
  directors: string[];
  palette: Swatch[];
  strip: (string | null)[];
  still: string | null;
  metrics: Record<string, number>;
  episode_title?: string | null;
  /** The fields below come with a full FilmDetail; cards that need them degrade without. */
  hue?: number[];
  duration?: number | null;
  stills?: { url: string; t: number; palette?: Swatch[] }[];
}

export interface DrawOptions {
  format: CardFormat;
  theme: CardTheme;
  withFrame: boolean;
  swatches: number;
}

export function setup(canvas: HTMLCanvasElement, o: DrawOptions) {
  const { w: W, h: H } = FORMATS[o.format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const t = THEMES[o.theme];
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  return { ctx, t, W, H };
}

export function heading(ctx: CanvasRenderingContext2D, t: Theme, kicker: string, title: string, sub: string, x: number, y: number, w: number, size: number): number {
  ctx.font = `600 ${Math.round(size * 0.34)}px ${FONT}`;
  ctx.fillStyle = t.muted;
  ctx.fillText(kicker.toUpperCase(), x, y + size * 0.3);
  y += size * 0.55;
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.fillStyle = t.ink;
  const lines = wrap(ctx, title, w, 2);
  lines.forEach((ln, i) => ctx.fillText(ln, x, y + size * (i + 0.9) * 1.06));
  y += size * lines.length * 1.06 + size * 0.15;
  if (sub) {
    const s = Math.round(size * 0.4);
    ctx.font = `500 ${s}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(wrap(ctx, sub, w, 1)[0] ?? "", x, y + s * 1.2);
    y += s * 1.6;
  }
  return y;
}

type Headed = { title: string; year: number | null; directors: string[]; episode_title?: string | null };
/** The card title: the show's name for an episode (its code and name go in the subtitle). */
export const cardTitle = (f: Headed) => cardHeading(f).title;
export const sub = (f: Headed, code = true) => cardHeading(f, code).sub;

/** A row of small swatches; returns the right edge. */
export function chips(ctx: CanvasRenderingContext2D, palette: Swatch[], n: number, x: number, y: number, size: number, gap: number) {
  cardSwatches(palette, n).forEach((s, i) => {
    ctx.fillStyle = s.hex;
    roundRect(ctx, x + i * (size + gap), y, size, size, size * 0.22);
    ctx.fill();
  });
}

/** The palette as one rounded, proportional bar. */
export function paletteBar(ctx: CanvasRenderingContext2D, palette: Swatch[], x: number, y: number, w: number, h: number) {
  const sw = cardSwatches(palette, 6).sort((a, b) => b.share - a.share);
  const total = sw.reduce((a, s) => a + s.share, 0) || 1;
  ctx.save();
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.clip();
  let bx = x;
  for (const s of sw) {
    ctx.fillStyle = s.hex;
    ctx.fillRect(bx, y, (s.share / total) * w + 0.5, h);
    bx += (s.share / total) * w;
  }
  ctx.restore();
}

/** A film in numbers: frame, title, and the 4 most telling facts as big figures. */
export async function drawFactsCard(canvas: HTMLCanvasElement, film: ShareFilm, facts: Fact[], o: DrawOptions) {
  const { ctx, t, W, H } = setup(canvas, o);
  const img = o.withFrame && film.still ? await loadImage(film.still) : null;
  const pad = o.format === "wide" ? 64 : 72;
  const top = facts.slice(0, o.format === "story" ? 6 : 4);
  let x = pad;
  let w = W - pad * 2;
  let y = pad;
  // On wide the frame stands in a left column with the palette bar under it; elsewhere it tops the card.
  let sideBar: { x: number; y: number; w: number } | null = null;
  if (o.format === "wide") {
    if (img) {
      // The frame and its palette bar stand as one block, centered in the column.
      const colW = Math.round(W * 0.38);
      const fb = fitBox(img.width, img.height, colW, H - pad * 2 - 90);
      const top0 = pad + Math.max(0, (H - pad * 2 - (fb.h + 24 + 26)) / 2);
      const fr = drawFit(ctx, img, pad, top0, colW, fb.h, 22, "start");
      sideBar = { x: pad, y: fr.y + fr.h + 24, w: fr.w };
      x = pad + fr.w + 48;
      w = W - x - pad;
    }
  } else if (img) {
    const fr = drawFit(ctx, img, pad, y, w, o.format === "story" ? 520 : 330, 26);
    y = fr.y + fr.h + 48;
  }
  y = heading(ctx, t, "in numbers", cardTitle(film), sub(film), x, y, w, o.format === "wide" ? 54 : 68) + 34;
  const cols = 2;
  const rows = Math.ceil(top.length / cols);
  const gap = 18;
  const footerY = H - pad;
  const barH = 26;
  const avail = footerY - 60 - barH - 30 - y;
  const th = Math.min(o.format === "story" ? 250 : 210, (avail - gap * (rows - 1)) / rows);
  const tw = (w - gap) / cols;
  top.forEach((f, i) => {
    const tx = x + (i % cols) * (tw + gap);
    const ty = y + Math.floor(i / cols) * (th + gap);
    ctx.fillStyle = t.line;
    roundRect(ctx, tx, ty, tw, th, 20);
    ctx.fill();
    const big = Math.min(th * 0.42, tw * 0.22);
    ctx.font = `800 ${big}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(wrap(ctx, f.big, tw - 48, 1)[0] ?? "", tx + 24, ty + 24 + big * 0.95);
    const ls = Math.max(18, Math.min(26, big * 0.34));
    ctx.font = `500 ${ls}px ${FONT}`;
    ctx.fillStyle = t.muted;
    wrap(ctx, f.label, tw - 48, 2).forEach((ln, j) => ctx.fillText(ln, tx + 24, ty + 24 + big * 1.25 + ls * (j + 0.9) * 1.2));
  });
  y += rows * th + (rows - 1) * gap + 30;
  // The palette as one proportional bar, so the card still carries the film's colors.
  if (sideBar) paletteBar(ctx, film.palette, sideBar.x, sideBar.y, sideBar.w, barH);
  else paletteBar(ctx, film.palette, x, y, w, barH);
  drawFooter(ctx, t, x, footerY, w, o.format === "wide" ? 24 : 28, "the look of a film, measured");
}

/** A series or group: one color band per film or episode, in order, with its colors. */
interface GroupRow {
  label: string;
  note: string;
  film: Pick<ShareFilm, "strip" | "palette">;
  /** How many members the row stands for. */
  count?: number;
}

/** Rows for a show: every episode when they fit; otherwise one row per season (its episodes' bands in
 * order, the palette pooled), or evenly spaced episodes when there is a single season. */
export function episodeRows(films: ShareFilm[], cap: number): Required<GroupRow>[] {
  const one = (f: ShareFilm): Required<GroupRow> => ({ label: episodeOf(f.title)?.code ?? f.title, note: "", film: f, count: 1 });
  if (films.length <= cap) return films.map(one);
  const bySeason = new Map<number, ShareFilm[]>();
  for (const f of films) {
    const code = episodeOf(f.title)?.code ?? "";
    const s = Number(code.slice(1, code.indexOf("E")));
    bySeason.set(s, [...(bySeason.get(s) ?? []), f]);
  }
  if (bySeason.size > 1 && bySeason.size <= cap)
    return [...bySeason].map(([s, eps]) => ({
      label: `Season ${s}`,
      note: `${eps.length} episode${eps.length === 1 ? "" : "s"}`,
      film: { strip: eps.flatMap((f) => f.strip), palette: eps.flatMap((f) => f.palette).sort((a, b) => b.share - a.share) },
      count: eps.length,
    }));
  const step = (films.length - 1) / (cap - 1);
  return Array.from({ length: cap }, (_, i) => one(films[Math.round(i * step)] as ShareFilm));
}

export async function drawGroupCard(canvas: HTMLCanvasElement, name: string, kicker: string, line: string, films: ShareFilm[], o: DrawOptions) {
  const { ctx, t, W, H } = setup(canvas, o);
  const pad = o.format === "wide" ? 64 : 72;
  const w = W - pad * 2;
  const cap = o.format === "story" ? 14 : o.format === "wide" ? 8 : 10;
  const episodes = films.length > 0 && films.every((f) => episodeOf(f.title));
  const rows: Required<GroupRow>[] = episodes ? episodeRows(films, cap) : films.slice(0, cap).map((f) => ({ label: f.title, note: f.year ? String(f.year) : "", film: f, count: 1 }));
  const shown = rows;
  const img = o.withFrame ? await loadImage(films.find((f) => f.still)?.still ?? "") : null;
  let y = pad;
  if (img && o.format !== "wide") {
    const fr = drawFit(ctx, img, pad, y, w, o.format === "story" ? 460 : 300, 26);
    y = fr.y + fr.h + 44;
  }
  y = heading(ctx, t, kicker, name, line, pad, y, w, o.format === "wide" ? 54 : 64) + 30;
  const footerY = H - pad;
  const rowH = Math.min(o.format === "story" ? 92 : 80, (footerY - 70 - y) / shown.length);
  const label = Math.max(16, Math.min(24, rowH * 0.3));
  const labelW = Math.min(w * 0.3, 300);
  const chipS = Math.min(rowH * 0.42, 30);
  const chipsW = chipS * 4 + 8 * 3;
  shown.forEach(({ label: name1, note: second, film: f }, i) => {
    const ry = y + i * rowH;
    ctx.font = `600 ${label}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(wrap(ctx, name1, labelW - 12, 1)[0] ?? "", pad, ry + rowH * 0.42);
    ctx.font = `500 ${label * 0.8}px ${FONT}`;
    ctx.fillStyle = t.faint;
    if (second) ctx.fillText(second, pad, ry + rowH * 0.42 + label * 1.05);
    const sx = pad + labelW;
    const sw = w - labelW - chipsW - 24;
    const cells = f.strip.filter((c): c is string => !!c);
    ctx.save();
    roundRect(ctx, sx, ry + rowH * 0.18, sw, rowH * 0.5, 8);
    ctx.clip();
    ctx.fillStyle = t.line;
    ctx.fillRect(sx, ry, sw, rowH);
    cells.forEach((c, j) => {
      ctx.fillStyle = c;
      ctx.fillRect(sx + (j * sw) / cells.length, ry + rowH * 0.18, sw / cells.length + 0.8, rowH * 0.5);
    });
    ctx.restore();
    chips(ctx, f.palette, 4, sx + sw + 24, ry + rowH * 0.43 - chipS / 2, chipS, 8);
  });
  const covered = shown.reduce((n, r) => n + r.count, 0);
  if (films.length > covered) {
    ctx.font = `500 ${label}px ${FONT}`;
    ctx.fillStyle = t.faint;
    ctx.fillText(`+ ${films.length - covered} more`, pad, y + shown.length * rowH + label);
  }
  drawFooter(ctx, t, pad, footerY, w, o.format === "wide" ? 24 : 28, `each band: one ${episodes ? "episode" : "film"}, beginning to end`);
}

/** Films side by side: their colors and the measures where they differ most. */
export async function drawCompareCard(canvas: HTMLCanvasElement, films: ShareFilm[], lines: string[], o: DrawOptions) {
  const { ctx, t, W, H } = setup(canvas, o);
  const pad = o.format === "wide" ? 64 : 72;
  const w = W - pad * 2;
  const shown = films.slice(0, 4);
  const imgs = o.withFrame ? await Promise.all(shown.map((f) => (f.still ? loadImage(f.still) : Promise.resolve(null)))) : [];
  const title = shown.length === 2 ? `${shown[0]!.title} vs ${shown[1]!.title}` : `${shown.length} films side by side`;
  let y = heading(ctx, t, "compare", title, "", pad, pad, w, o.format === "wide" ? 50 : 60) + 26;
  const footerY = H - pad;
  const linesH = lines.length ? Math.min(lines.length, 3) * 44 + 30 : 0;
  const block = (footerY - 70 - linesH - y) / shown.length;
  shown.forEach((f, i) => {
    const by = y + i * block;
    const img = imgs[i];
    const ih = Math.min(block - 24, o.format === "wide" ? 130 : 190);
    // Every row reserves the same 16:9 slot so the text lines up; the frame sits whole inside it.
    const slotW = ih * (16 / 9);
    let x = pad;
    if (img) {
      drawFit(ctx, img, pad, by, slotW, ih, 16, "start", "center");
      x = pad + slotW + 28;
    }
    const iw = W - pad - x;
    ctx.font = `700 ${Math.min(40, ih * 0.24)}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(wrap(ctx, f.title, iw, 1)[0] ?? "", x, by + ih * 0.24);
    ctx.font = `500 ${Math.min(24, ih * 0.14)}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(wrap(ctx, sub(f, false) || " ", iw, 1)[0] ?? "", x, by + ih * 0.42);
    const sw = cardSwatches(f.palette, 6);
    const cw = (iw - 8 * (sw.length - 1)) / Math.max(1, sw.length);
    sw.forEach((s, j) => {
      ctx.fillStyle = s.hex;
      roundRect(ctx, x + j * (cw + 8), by + ih * 0.52, cw, ih * 0.3, 8);
      ctx.fill();
    });
    const cells = f.strip.filter((c): c is string => !!c);
    ctx.save();
    roundRect(ctx, x, by + ih * 0.88, iw, ih * 0.12, 4);
    ctx.clip();
    cells.forEach((c, j) => {
      ctx.fillStyle = c;
      ctx.fillRect(x + (j * iw) / cells.length, by + ih * 0.88, iw / cells.length + 0.8, ih * 0.12);
    });
    ctx.restore();
  });
  y += shown.length * block + 10;
  ctx.font = `500 ${o.format === "wide" ? 24 : 28}px ${FONT}`;
  lines.slice(0, 3).forEach((ln, i) => {
    ctx.fillStyle = t.ink;
    ctx.fillText(wrap(ctx, ln, w, 1)[0] ?? "", pad, y + i * 44 + 30);
  });
  drawFooter(ctx, t, pad, footerY, w, o.format === "wide" ? 24 : 28, "aligned on the share of runtime");
}

