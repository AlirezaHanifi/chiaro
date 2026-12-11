/** More share cards for one film: its personality, its barcode and a contact sheet of frames.
 * Same canvas toolkit as the palette card; each draws at the card's real pixel size. */
import { api, type Series, type Swatch } from "../api";
import { archetype, oklchToHex, pickEven, tickLabel, traitMeters } from "./look";
import { clock } from "./format";
import { cardSwatches, type Theme, drawFit, drawFooter, drawTimeAxis, FONT, loadImage, MONO, roundRect, wrap } from "./paletteCard";
import { cardTitle, type DrawOptions, heading, type ShareFilm, setup, sub } from "./shareCards";

const TICK_SIZE = (o: DrawOptions) => (o.format === "wide" ? 18 : 20);

// ---------------------------------------------------------------------------------------------
// Personality

/** Trait meter colors: the track runs between two ends that mean something. */
function trackColors(key: string, t: Theme, palette: Swatch[]): [string, string] {
  switch (key) {
    case "brightness":
      return ["#141416", "#f1eee6"];
    case "warmth":
      return [oklchToHex(0.62, 0.12, 250), oklchToHex(0.8, 0.14, 65)];
    case "saturation": {
      const vivid = [...palette].sort((a, b) => b.share - a.share).slice(0, 4)[0]?.hex ?? "#c0643a";
      return ["#8d8b86", vivid];
    }
    default:
      return [t.faint, t.ink];
  }
}

/** The film's personality: an archetype in a few big words, four trait meters, the palette. */
export async function drawPersonalityCard(canvas: HTMLCanvasElement, film: ShareFilm, o: DrawOptions) {
  const { ctx, t, W, H } = setup(canvas, o);
  const img = o.withFrame && film.still ? await loadImage(film.still) : null;
  const a = archetype(film.metrics);
  const traits = traitMeters(film.metrics);
  const wide = o.format === "wide";
  const story = o.format === "story";
  const pad = wide ? 64 : 72;
  const footerY = H - pad;
  const footerTop = footerY - 50;
  const sw = cardSwatches(film.palette, 6);

  // Columns: portrait is one; wide is [frame + whose look] [verdict] [meters].
  const gapC = 48;
  const frameW = wide && img ? Math.round(W * 0.28) : 0;
  const c1x = pad + (frameW ? frameW + gapC : 0);
  const c1w = wide ? Math.round((W - c1x - pad - gapC) * 0.5) : W - pad * 2;
  const c2x = wide ? c1x + c1w + gapC : pad;
  const c2w = wide ? W - pad - c2x : c1w;

  const whose = (x: number, y0: number, w: number): number => {
    let yy = y0;
    const ts = wide ? 32 : 40;
    ctx.font = `700 ${ts}px ${FONT}`;
    ctx.fillStyle = t.ink;
    const tl = wrap(ctx, cardTitle(film), w, 2);
    tl.forEach((ln, i) => ctx.fillText(ln, x, yy + ts * (i + 0.9) * 1.1));
    yy += ts * tl.length * 1.1 + 6;
    const s2 = sub(film);
    if (s2) {
      ctx.font = `500 ${Math.round(ts * 0.6)}px ${FONT}`;
      ctx.fillStyle = t.muted;
      ctx.fillText(wrap(ctx, s2, w, 1)[0] ?? "", x, yy + ts * 0.75);
      yy += ts * 0.95;
    }
    return yy;
  };

  let y = pad;
  if (wide && img) {
    // The frame whole in the left column, and whose look it is right under it.
    const fr = drawFit(ctx, img, pad, pad, frameW, 300, 22, "start");
    whose(pad, fr.y + fr.h + 28, frameW);
  }
  if (!wide && img) {
    const fr = drawFit(ctx, img, pad, y, c1w, story ? 500 : 290, 26);
    y = fr.y + fr.h + (story ? 52 : 36);
  } else if (!wide) y += story ? 90 : 30;

  // Kicker, then the verdict as big as it can be in two lines.
  ctx.textBaseline = "alphabetic";
  ctx.font = `600 ${wide ? 20 : 24}px ${FONT}`;
  ctx.fillStyle = t.muted;
  ctx.fillText("THE LOOK, IN A WORD", c1x, y + 24);
  y += wide ? 56 : 62;
  let size = story ? 130 : wide ? 92 : 112;
  let lines: string[] = [];
  for (; size > 40; size -= 4) {
    ctx.font = `800 ${size}px ${FONT}`;
    lines = wrap(ctx, a.name, c1w, 3);
    if (lines.length <= 2 && lines.every((ln) => ctx.measureText(ln).width <= c1w)) break;
  }
  ctx.fillStyle = t.ink;
  lines.forEach((ln, i) => ctx.fillText(ln, c1x, y + size * (i + 0.85) * 1.04));
  y += size * lines.length * 1.04 + size * 0.25;
  const bs = wide ? 28 : story ? 38 : 34;
  ctx.font = `500 ${bs}px ${FONT}`;
  ctx.fillStyle = t.muted;
  const blurb = wrap(ctx, a.blurb, c1w, 2);
  blurb.forEach((ln, i) => ctx.fillText(ln, c1x, y + bs * (i + 1) * 1.3));
  y += bs * blurb.length * 1.3 + bs * 0.9;

  // Whose look it is (already drawn under the frame on wide when there is one).
  if (!(wide && img)) y = whose(c1x, y, c1w);

  // Meters (and the palette ribbon under them).
  let my = wide ? pad + 8 : y + (story ? 44 : 30);
  const ribbonH = wide ? 64 : 60;
  const room = footerTop - my - ribbonH - 36;
  const rowH = Math.max(58, Math.min(story ? 120 : 96, traits.length ? room / traits.length : 96));
  const ls = wide ? 21 : 24;
  traits.forEach((tr) => {
    const [c0, c1] = trackColors(tr.key, t, film.palette);
    ctx.textAlign = "left";
    ctx.font = `500 ${ls}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(tr.left, c2x, my + ls);
    ctx.textAlign = "right";
    ctx.fillText(tr.right, c2x + c2w, my + ls);
    ctx.textAlign = "center";
    ctx.font = `700 ${ls * 1.1}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(tr.word, c2x + c2w / 2, my + ls);
    ctx.textAlign = "left";
    const ty = my + ls + 18;
    const th = 12;
    const g = ctx.createLinearGradient(c2x, 0, c2x + c2w, 0);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    roundRect(ctx, c2x, ty, c2w, th, th / 2);
    ctx.fill();
    const mx = c2x + 16 + tr.pos * (c2w - 32);
    ctx.beginPath();
    ctx.arc(mx, ty + th / 2, 17, 0, Math.PI * 2);
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = t.ink;
    ctx.stroke();
    my += rowH;
  });
  if (traits.length === 0) {
    ctx.font = `500 ${ls}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText("Not enough measurements for trait meters yet.", c2x, my + ls);
    my += rowH;
  }
  // Palette ribbon: the film's colors, proportional.
  const rs = [...sw].sort((x, z) => z.share - x.share);
  const total = rs.reduce((acc, s) => acc + s.share, 0) || 1;
  const ry = Math.min(footerTop - ribbonH, my + 14);
  ctx.save();
  roundRect(ctx, c2x, ry, c2w, ribbonH * 0.7, 16);
  ctx.clip();
  let bx = c2x;
  for (const s of rs) {
    ctx.fillStyle = s.hex;
    ctx.fillRect(bx, ry, (s.share / total) * c2w + 0.6, ribbonH);
    bx += (s.share / total) * c2w;
  }
  ctx.restore();
  ctx.font = `500 ${ls * 0.85}px ${FONT}`;
  ctx.fillStyle = t.faint;
  ctx.fillText(wrap(ctx, "Meters compare against fixed reference scales, not other films.", c2w, 1)[0] ?? "", c2x, ry + ribbonH * 0.7 + ls * 1.5);
  drawFooter(ctx, t, pad, footerY, W - pad * 2, wide ? 24 : 28, "the look of a film, measured");
}

// ---------------------------------------------------------------------------------------------
// Barcode

/** Paint a series as columns (each split among the colors on screen, lighter on top, like the
 * timeline on the film page) or, without a series, from the one-color-per-slice strip. Returns the
 * number of columns that carry data (trailing empty ones are the end credits). */
export function paintBars(ctx: CanvasRenderingContext2D, t: Theme, series: Series | null, strip: (string | null)[], x: number, y: number, w: number, h: number): { n: number; total: number } {
  const total = series ? series.strip.length : strip.length;
  let n = total;
  const empty = (i: number) => (series ? (series.strip[i] ?? []).length === 0 : !strip[i]);
  while (n > 0 && empty(n - 1)) n--;
  if (n === 0) return { n: 0, total };
  const cw = w / n;
  for (let i = 0; i < n; i++) {
    const x0 = x + Math.floor(i * cw);
    const x1 = x + Math.ceil((i + 1) * cw);
    if (series) {
      const cells = [...(series.strip[i] ?? [])].sort((a, b) => b[0] - a[0]);
      const sum = cells.reduce((s, [, share]) => s + share, 0);
      let yy = y;
      for (const [cell, share] of cells) {
        const ch = sum > 0 ? (share / sum) * h : 0;
        ctx.fillStyle = series.cells[String(cell)] ?? "#000";
        ctx.fillRect(x0, Math.floor(yy), x1 - x0, Math.ceil(ch) + 1);
        yy += ch;
      }
      if (sum === 0) {
        ctx.fillStyle = t.line;
        ctx.fillRect(x0, y, x1 - x0, h);
      }
    } else {
      ctx.fillStyle = strip[i] ?? t.line;
      ctx.fillRect(x0, y, x1 - x0, h);
    }
  }
  return { n, total };
}

/** The movie barcode: the whole film's color, moment by moment, as one tall poster. Fetches the
 * dense series (up to 720 columns); falls back to the film's strip if that fails. */
export async function drawBarcodeCard(canvas: HTMLCanvasElement, film: ShareFilm, o: DrawOptions) {
  let series: Series | null = null;
  try {
    const s = await api<Series>(`/films/${film.id}/series?bins=720`);
    if (s.strip.some((c) => c.length > 0)) series = s;
  } catch {
    /* use the strip */
  }
  const { ctx, t, W, H } = setup(canvas, o);
  const wide = o.format === "wide";
  const pad = wide ? 64 : 72;
  const w = W - pad * 2;
  const footerY = H - pad;
  const footerTop = footerY - 50;
  const label = TICK_SIZE(o);
  const y = heading(ctx, t, "movie barcode", cardTitle(film), sub(film), pad, pad, w, wide ? 50 : o.format === "story" ? 70 : 60) + 26;
  const axis = label * 2.3 + label * 2.6 + label * 0.3;
  const h = Math.max(120, footerTop - y - axis - 24);
  ctx.save();
  roundRect(ctx, pad, y, w, h, 18);
  ctx.clip();
  ctx.fillStyle = t.line;
  ctx.fillRect(pad, y, w, h);
  const { n, total } = paintBars(ctx, t, series, film.strip, pad, y, w, h);
  ctx.restore();
  const dur = series?.duration ?? film.duration ?? 0;
  drawTimeAxis(ctx, t, pad, y + h, w, label, dur > 0 && total > 0 ? dur * (n / total) : 0, n < total, "one line per moment");
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "color over the runtime");
}

// ---------------------------------------------------------------------------------------------
// Frames

/** A contact sheet: evenly spaced stills, each with its own palette bar and timestamp. */
export async function drawFramesCard(canvas: HTMLCanvasElement, film: ShareFilm, o: DrawOptions) {
  const stills = film.stills ?? [];
  const wide = o.format === "wide";
  const story = o.format === "story";
  const cols = wide ? 3 : 2;
  const rows = story ? 3 : wide ? 2 : 3;
  const chosen = pickEven(stills.length, cols * rows).map((i) => stills[i]!);
  const imgs = await Promise.all(chosen.map((s) => loadImage(s.url)));
  const { ctx, t, W, H } = setup(canvas, o);
  const pad = wide ? 64 : 72;
  const w = W - pad * 2;
  const footerY = H - pad;
  const footerTop = footerY - 50;
  const y0 = heading(ctx, t, "frames", cardTitle(film), sub(film), pad, pad, w, wide ? 46 : story ? 66 : 54) + 26;
  const gap = wide ? 22 : 26;
  const real = Math.max(1, Math.ceil(chosen.length / cols));
  // Tiles take the stills' own shape (the middle one stands for them all), so nothing is cropped
  // and no letterbox shows. When the rows don't fit, tiles shrink and the grid stays centered.
  const aspects = imgs.filter((i): i is HTMLImageElement => !!i).map((i) => i.width / i.height).sort((a, b) => a - b);
  const aspect = aspects[aspects.length >> 1] ?? 16 / 9;
  const metaH = wide ? 52 : 62;
  const avail = footerTop - y0;
  const cellW = (w - gap * (cols - 1)) / cols;
  const fitH = (avail - real * (metaH + gap) + gap) / real;
  const th = Math.max(60, Math.min(cellW / aspect, fitH));
  const tw = Math.min(cellW, th * aspect);
  const gridW = cols * tw + (cols - 1) * gap;
  const gx = pad + (w - gridW) / 2;
  const blockH = real * th + real * metaH + (real - 1) * gap;
  const top = y0 + Math.max(0, (avail - blockH) / 2 - 8);
  const fallback = cardSwatches(film.palette, 5);
  chosen.forEach((s, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gx + col * (tw + gap);
    const y = top + row * (th + metaH + gap);
    const img = imgs[i];
    if (img) drawFit(ctx, img, x, y, tw, th, wide ? 12 : 16);
    else {
      ctx.fillStyle = t.line;
      roundRect(ctx, x, y, tw, th, 14);
      ctx.fill();
    }
    // Its palette, as a thin proportional bar (the film's top colors when the still has none).
    const own = (s as { palette?: Swatch[] }).palette;
    const pal = own && own.length ? [...own].sort((a, b) => b.share - a.share).slice(0, 5) : fallback;
    const total = pal.reduce((acc, p) => acc + p.share, 0) || 1;
    const by = y + th + 10;
    const bh = wide ? 10 : 12;
    ctx.save();
    roundRect(ctx, x, by, tw, bh, bh / 2);
    ctx.clip();
    let bx = x;
    for (const p of pal) {
      ctx.fillStyle = p.hex;
      ctx.fillRect(bx, by, (p.share / total) * tw + 0.6, bh);
      bx += (p.share / total) * tw;
    }
    ctx.restore();
    ctx.font = `500 ${wide ? 17 : 20}px ${MONO}`;
    ctx.fillStyle = t.muted;
    ctx.textAlign = "left";
    const hm = (film.duration ?? 0) >= 3600;
    ctx.fillText(hm ? clock(s.t) : tickLabel(s.t, false), x, by + bh + (wide ? 22 : 26));
  });
  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, "moments across the runtime");
}
