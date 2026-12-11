/** Draws a film's palette as a shareable image: frame, title, a color wheel (the palette as a ring,
 * the hue distribution as petals around it), swatches with names and hex codes, and the film's
 * color over its runtime. Pure canvas, so it works offline and needs no server. */
import { cardHeading } from "./format";
import type { Swatch } from "../api";
import { type HueShare, hueSectors, hueVerdict, oklchToHex, tickTimes } from "./look";

export type CardFormat = "post" | "story" | "wide";
export type CardTheme = "dark" | "light";
export type Theme = (typeof THEMES)["dark"];

export const FORMATS: Record<CardFormat, { w: number; h: number; label: string; hint: string }> = {
  post: { w: 1080, h: 1350, label: "Post", hint: "4:5, Instagram feed" },
  story: { w: 1080, h: 1920, label: "Story", hint: "9:16, stories and reels" },
  wide: { w: 1600, h: 900, label: "Wide", hint: "16:9, X, Bluesky, wallpapers" },
};

export interface CardData {
  title: string;
  year: number | null;
  directors: string[];
  palette: Swatch[];
  strip: (string | null)[];
  frame: string | null; // image URL (same origin)
  /** 36-bin hue histogram (FilmDetail.hue); the wheel's petals. Optional: no petals without it. */
  hue?: number[];
  /** Runtime in seconds; gives the strip its time ticks. */
  duration?: number | null;
  /** Saturation (C×100), so a near black-and-white film isn't given a hue name. */
  saturation?: number | null;
  /** The episode's own name; an episode card is titled with the show and subtitled with its code. */
  episode_title?: string | null;
}

export interface CardOptions {
  format: CardFormat;
  theme: CardTheme;
  withFrame: boolean;
  swatches: number;
}

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export const THEMES = {
  dark: { bg: "#0e0e10", ink: "#f4f2ee", muted: "#9b988f", faint: "#5d5b56", line: "#26252a" },
  light: { bg: "#f5f2ec", ink: "#18171a", muted: "#6a675f", faint: "#a29e94", line: "#dedad1" },
};

/** Relative luminance (WCAG) of a #rrggbb color. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Ink that reads on top of a swatch. */
export function inkOn(hex: string): string {
  return luminance(hex) > 0.36 ? "rgba(0,0,0,0.78)" : "rgba(255,255,255,0.92)";
}

/** Swatches for the card: the most prominent first, then ordered dark → light so the row reads
 * as a gradient instead of a jumble. */
export function cardSwatches(palette: Swatch[], n: number): Swatch[] {
  return [...palette]
    .sort((a, b) => b.share - a.share)
    .slice(0, n)
    .sort((a, b) => luminance(a.hex) - luminance(b.hex));
}

export function fileName(d: CardData, format: CardFormat): string {
  const slug = `${d.title}${d.year ? ` ${d.year}` : ""}`
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "film"}-palette-${format}.png`;
}

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** The largest size with the image's aspect ratio that fits inside `maxW` x `maxH`. Never crops,
 * never upscales past the box. A missing or zero-sized image fills the box. */
export function fitBox(imgW: number, imgH: number, maxW: number, maxH: number): { w: number; h: number } {
  if (!(imgW > 0) || !(imgH > 0)) return { w: Math.max(0, maxW), h: Math.max(0, maxH) };
  const k = Math.min(maxW / imgW, maxH / imgH);
  return { w: imgW * k, h: imgH * k };
}

/**
 * Draw the whole of `img`, scaled to fit inside the box and placed at its top (`vAlign` "top") or
 * middle, and across it per `align` (centered by default). Rounded corners follow the drawn image,
 * not the box, so no letterbox shows. Returns the rectangle actually drawn, so layouts can flow
 * the rest of the card from its real height.
 */
export function drawFit(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  align: "start" | "center" | "end" = "center",
  vAlign: "top" | "center" = "top",
): { x: number; y: number; w: number; h: number } {
  const f = fitBox(img.width, img.height, w, h);
  const dx = x + (align === "start" ? 0 : align === "end" ? w - f.w : (w - f.w) / 2);
  const dy = y + (vAlign === "center" ? (h - f.h) / 2 : 0);
  ctx.save();
  roundRect(ctx, dx, dy, f.w, f.h, Math.min(r, f.w / 2, f.h / 2));
  ctx.clip();
  ctx.drawImage(img, dx, dy, f.w, f.h);
  ctx.restore();
  return { x: dx, y: dy, w: f.w, h: f.h };
}

/** Lines of `text` that fit `maxW`, at most `maxLines` (the last one ellipsized). */
export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1] ?? "";
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return lines;
}

/** Title block; returns its bottom y. */
export function drawTitle(ctx: CanvasRenderingContext2D, d: CardData, t: (typeof THEMES)["dark"], x: number, y: number, w: number, size: number): number {
  ctx.fillStyle = t.ink;
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${size}px ${FONT}`;
  const head = cardHeading(d);
  const lines = wrap(ctx, head.title, w, 2);
  lines.forEach((ln, i) => ctx.fillText(ln, x, y + size * (i + 0.85) * 1.08));
  let bottom = y + size * lines.length * 1.08 + size * 0.1;
  const sub = head.sub;
  if (sub) {
    const s = Math.round(size * 0.42);
    ctx.font = `500 ${s}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(wrap(ctx, sub, w, 1)[0] ?? "", x, bottom + s * 1.25);
    bottom += s * 1.6;
  }
  return bottom;
}

/** Swatches with hex inside and name plus share of the picture under each; returns the bottom y. */
export function drawSwatches(ctx: CanvasRenderingContext2D, t: Theme, sw: Swatch[], x: number, y: number, w: number, h: number): number {
  const gap = Math.round(w * 0.012);
  const cw = (w - gap * (sw.length - 1)) / sw.length;
  const r = Math.min(18, cw * 0.18);
  const hexSize = Math.max(14, Math.min(26, cw * 0.17));
  const nameSize = Math.max(15, Math.min(22, cw * 0.15));
  ctx.textBaseline = "alphabetic";
  sw.forEach((s, i) => {
    const cx = x + i * (cw + gap);
    ctx.fillStyle = s.hex;
    roundRect(ctx, cx, y, cw, h, r);
    ctx.fill();
    ctx.fillStyle = inkOn(s.hex);
    ctx.font = `600 ${hexSize}px ${MONO}`;
    ctx.textAlign = "center";
    ctx.fillText(s.hex.toUpperCase(), cx + cw / 2, y + h - hexSize * 0.9);
    ctx.textAlign = "left";
    ctx.font = `600 ${nameSize}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(wrap(ctx, s.name, cw, 1)[0] ?? "", cx + 2, y + h + nameSize * 1.5);
    ctx.font = `500 ${nameSize * 0.92}px ${MONO}`;
    ctx.fillStyle = t.muted;
    ctx.fillText(`${Math.round(s.share * 100)}%`, cx + 2, y + h + nameSize * 2.75);
  });
  return y + h + nameSize * 3;
}

/** The film's dominant color over time, with time ticks and a caption saying what it is.
 * Returns the bottom y. `duration` (seconds) places the ticks; trailing empty slices (the end
 * credits are left out of the analysis) are trimmed so the ticks stay honest. */
export function drawStrip(
  ctx: CanvasRenderingContext2D,
  strip: (string | null)[],
  t: Theme,
  x: number,
  y: number,
  w: number,
  h: number,
  labelSize: number,
  duration?: number | null,
): number {
  let n = strip.length;
  while (n > 0 && !strip[n - 1]) n--;
  if (n === 0) return y;
  const trimmed = n < strip.length;
  ctx.save();
  roundRect(ctx, x, y, w, h, Math.min(10, h / 3));
  ctx.clip();
  const cw = w / n;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = strip[i] ?? t.line;
    ctx.fillRect(x + i * cw, y, cw + 0.8, h);
  }
  ctx.restore();
  return drawTimeAxis(ctx, t, x, y + h, w, labelSize, duration && duration > 0 ? duration * (n / strip.length) : 0, trimmed);
}

/** Time ticks under a strip plus a plain-words caption. `runtime` is the seconds the strip covers
 * (0 to skip the ticks). Returns the bottom y. */
export function drawTimeAxis(
  ctx: CanvasRenderingContext2D,
  t: Theme,
  x: number,
  y: number,
  w: number,
  labelSize: number,
  runtime: number,
  trimmed: boolean,
  what = "one stripe per moment",
): number {
  let by = y;
  if (runtime > 0) {
    ctx.font = `500 ${labelSize}px ${MONO}`;
    ctx.fillStyle = t.muted;
    ctx.strokeStyle = t.faint;
    ctx.lineWidth = 2;
    for (const tick of tickTimes(runtime, w > 1000 ? 7 : 5)) {
      const tx = x + tick.at * w;
      ctx.beginPath();
      ctx.moveTo(tx, by + 4);
      ctx.lineTo(tx, by + 4 + labelSize * 0.45);
      ctx.stroke();
      ctx.textAlign = tick.at === 0 ? "left" : tick.at === 1 ? "right" : "center";
      ctx.fillText(tick.label, tx, by + labelSize * 1.9);
    }
    by += labelSize * 2.3;
  } else by += labelSize * 0.5;
  ctx.textAlign = "left";
  ctx.font = `500 ${labelSize}px ${FONT}`;
  ctx.fillStyle = t.muted;
  const caption = `The whole film, beginning to end, ${what}${trimmed ? " (end credits left out)" : ""}`;
  const lines = wrap(ctx, caption, w, 2);
  lines.forEach((ln, i) => ctx.fillText(ln, x, by + labelSize * (i + 1) * 1.3));
  return by + labelSize * lines.length * 1.3 + labelSize * 0.3;
}

/** Height `drawStrip` needs below the strip itself, for layout. */
export const stripExtra = (labelSize: number, withTicks: boolean) => labelSize * (withTicks ? 2.3 : 0.5) + labelSize * 2.6 + labelSize * 0.3;

/** Ink for text that sits on the page, tuned per theme. */
const petalColor = (t: Theme, deg: number, strength = 1) => (t === THEMES.dark ? oklchToHex(0.76, 0.15 * strength, deg) : oklchToHex(0.64, 0.16 * strength, deg));

/**
 * The color wheel: the palette as a ring (a segment per swatch, by share of the picture) with the
 * film's hue distribution around it as petals, each in its own hue. The leading hue is named in
 * the middle. `R` is the outer radius of the longest petal.
 */
export function drawWheel(ctx: CanvasRenderingContext2D, t: Theme, cx: number, cy: number, R: number, palette: Swatch[], hue: number[], saturation?: number | null) {
  const TAU = Math.PI * 2;
  const top = -Math.PI / 2;
  // Palette ring.
  const rIn = R * 0.42;
  const rOut = R * 0.64;
  const sw = [...palette].sort((a, b) => b.share - a.share).slice(0, 8);
  const total = sw.reduce((a, s) => a + s.share, 0) || 1;
  const gap = sw.length > 1 ? 0.035 : 0;
  let a0 = top;
  for (const s of sw) {
    const span = (s.share / total) * TAU;
    const a1 = a0 + span;
    const g = Math.min(gap, span * 0.4) / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rOut, a0 + g, a1 - g);
    ctx.arc(cx, cy, rIn, a1 - g, a0 + g, true);
    ctx.closePath();
    ctx.fillStyle = s.hex;
    ctx.fill();
    a0 = a1;
  }
  // Petals: one per hue bin, 0° at the top, clockwise (same orientation as the hue ring on the film page).
  const n = hue.length;
  const max = Math.max(...hue, 1e-9);
  const p0 = R * 0.72;
  const pMax = R - p0;
  const barW = n ? Math.max(2, ((TAU * p0) / n) * 0.62) : 0;
  ctx.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const deg = (i + 0.5) * (360 / n);
    const a = ((deg - 90) * Math.PI) / 180;
    const v = Math.max(0, hue[i] ?? 0) / max;
    const len = Math.sqrt(v) * pMax; // the root keeps small bins visible without hiding the big ones
    ctx.lineWidth = barW;
    // A dim dot for every hue so the wheel always reads as a wheel, then the petal on top.
    ctx.strokeStyle = petalColor(t, deg, 0.7);
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * p0, cy + Math.sin(a) * p0);
    ctx.lineTo(cx + Math.cos(a) * (p0 + 0.01), cy + Math.sin(a) * (p0 + 0.01));
    ctx.stroke();
    if (len > barW * 0.3) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = petalColor(t, deg);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * p0, cy + Math.sin(a) * p0);
      ctx.lineTo(cx + Math.cos(a) * (p0 + len), cy + Math.sin(a) * (p0 + len));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "butt";
  // The name in the middle.
  const v = hueVerdict(hue, saturation);
  const small = Math.max(13, R * 0.1);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `500 ${small}px ${FONT}`;
  ctx.fillStyle = t.muted;
  const innerW = rIn * 1.7;
  const word = v.word;
  let big = Math.max(16, R * 0.2);
  ctx.font = `700 ${big}px ${FONT}`;
  while (big > 12 && ctx.measureText(word).width > innerW) {
    big -= 1;
    ctx.font = `700 ${big}px ${FONT}`;
  }
  const lines = word.length > 10 && word.includes(" & ") ? word.split(" & ").map((s, i) => (i === 0 ? `${s} &` : s)) : [word];
  if (lines.length > 1) {
    big = Math.min(big, R * 0.15);
    ctx.font = `700 ${big}px ${FONT}`;
  }
  const blockH = small * 1.3 + lines.length * big * 1.1;
  const y0 = cy - blockH / 2;
  ctx.font = `500 ${small}px ${FONT}`;
  ctx.fillText(v.kicker, cx, y0 + small);
  ctx.font = `700 ${big}px ${FONT}`;
  ctx.fillStyle = t.ink;
  lines.forEach((ln, i) => ctx.fillText(ln, cx, y0 + small * 1.3 + big * (i + 0.9) * 1.1));
  ctx.textAlign = "left";
}

/** The three leading hues as dot, name and share. Vertical (`row` false) or in one row. Returns the bottom y. */
export function drawHueLegend(ctx: CanvasRenderingContext2D, t: Theme, hue: number[], x: number, y: number, w: number, size: number, row: boolean): number {
  const list: HueShare[] = hueSectors(hue)
    .filter((s) => s.share >= 0.03)
    .slice(0, 3);
  ctx.textBaseline = "alphabetic";
  if (row) {
    const cw = w / Math.max(1, list.length);
    list.forEach((s, i) => {
      const lx = x + i * cw;
      ctx.fillStyle = petalColor(t, s.deg);
      ctx.beginPath();
      ctx.arc(lx + size * 0.4, y + size * 0.62, size * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.fillStyle = t.ink;
      ctx.fillText(s.name, lx + size * 1.1, y + size);
      const nw = ctx.measureText(s.name).width;
      ctx.font = `500 ${size * 0.85}px ${MONO}`;
      ctx.fillStyle = t.muted;
      ctx.fillText(`${Math.round(s.share * 100)}%`, lx + size * 1.1 + nw + size * 0.4, y + size);
    });
    return y + size * 1.4;
  }
  list.forEach((s, i) => {
    const ly = y + i * size * 1.75;
    ctx.fillStyle = petalColor(t, s.deg);
    ctx.beginPath();
    ctx.arc(x + size * 0.45, ly + size * 0.62, size * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillStyle = t.ink;
    ctx.fillText(s.name, x + size * 1.3, ly + size);
    ctx.font = `500 ${size * 0.85}px ${MONO}`;
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.fillText(`${Math.round(s.share * 100)}%`, x + Math.min(w, size * 9), ly + size);
    ctx.textAlign = "left";
  });
  return y + list.length * size * 1.75;
}

export function drawFooter(
  ctx: CanvasRenderingContext2D,
  t: (typeof THEMES)["dark"],
  x: number,
  y: number,
  w: number,
  size: number,
  tagline = "colors by share of the picture",
) {
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.fillStyle = t.ink;
  // The half-lit disc of Chiaro's logo, then the name.
  const r = size * 0.45;
  ctx.beginPath();
  ctx.arc(x + r, y - size * 0.33, r, 0, Math.PI * 2);
  ctx.strokeStyle = t.ink;
  ctx.lineWidth = Math.max(2, size * 0.09);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + r, y - size * 0.33, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.fill();
  ctx.fillText("Chiaro", x + r * 2 + size * 0.35, y);
  ctx.font = `500 ${Math.round(size * 0.8)}px ${FONT}`;
  ctx.fillStyle = t.faint;
  ctx.textAlign = "right";
  ctx.fillText(tagline, x + w, y);
  ctx.textAlign = "left";
}

export async function drawPaletteCard(canvas: HTMLCanvasElement, d: CardData, o: CardOptions): Promise<void> {
  const { w: W, h: H } = FORMATS[o.format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const t = THEMES[o.theme];
  const img = o.withFrame && d.frame ? await loadImage(d.frame) : null;
  const sw = cardSwatches(d.palette, o.swatches);
  const hue = d.hue ?? [];
  const hasHue = hue.some((v) => v > 0);
  const hueNote = "Petals: the hues the film uses. Ring: its palette, by share of the picture.";
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const ticks = !!d.duration;

  if (o.format === "wide") {
    const pad = 64;
    const colW = hasHue ? 500 : 0;
    const x = pad;
    const lw = W - pad * 2 - (hasHue ? colW + 64 : 0);
    const footerTop = H - pad - 44;
    let y = pad;
    if (img) {
      // The frame whole, at its own shape, with the title beside it.
      const fr = drawFit(ctx, img, x, y, Math.round(lw * 0.5), 210, 22, "start");
      const tx = x + fr.w + 36;
      y = Math.max(fr.y + fr.h, drawTitle(ctx, d, t, tx, y, lw - fr.w - 36, 50)) + 28;
    } else {
      y += 6;
      y = drawTitle(ctx, d, t, x, y, lw, 50) + 28;
    }
    const stripH = 30;
    const labelSize = 17;
    const stripBlock = stripH + stripExtra(labelSize, ticks) + 26;
    const swH = Math.max(84, Math.min(200, footerTop - y - stripBlock - 70));
    y = drawSwatches(ctx, t, sw, x, y, lw, swH) + 28;
    drawStrip(ctx, d.strip, t, x, y, lw, stripH, labelSize, d.duration);
    if (hasHue) {
      const legendH = 40;
      const noteH = 56;
      const D = Math.min(colW, footerTop - pad - legendH - noteH - 30);
      const cx = W - pad - colW / 2;
      const cy = pad + D / 2;
      drawWheel(ctx, t, cx, cy, D / 2, d.palette, hue, d.saturation);
      const ly = cy + D / 2 + 22;
      drawHueLegend(ctx, t, hue, W - pad - colW + 10, ly, colW - 20, 24, true);
      ctx.font = `500 17px ${FONT}`;
      ctx.fillStyle = t.faint;
      wrap(ctx, hueNote, colW - 20, 2).forEach((ln, i) => ctx.fillText(ln, W - pad - colW + 10, ly + 24 * 1.4 + 22 + i * 23));
    }
    drawFooter(ctx, t, x, H - pad, W - pad * 2, 26);
    return;
  }

  const story = o.format === "story";
  const pad = 72;
  const w = W - pad * 2;
  let y = pad;
  if (img) {
    const fr = drawFit(ctx, img, pad, y, w, story ? 560 : 300, 26);
    y = fr.y + fr.h + (story ? 52 : 40);
  } else {
    y += story ? 120 : 20;
  }
  y = drawTitle(ctx, d, t, pad, y, w, story ? 76 : 62) + (story ? 44 : 32);
  const footer = H - pad;
  const footerTop = footer - 48;
  const stripH = story ? 44 : 34;
  const labelSize = story ? 21 : 19;
  const swH = story ? 120 : 96;
  const swBlock = swH + 70;
  const stripBlock = stripH + stripExtra(labelSize, ticks);
  if (hasHue) {
    const room = footerTop - y - swBlock - stripBlock - 76;
    const D = Math.max(210, Math.min(story ? 580 : 440, room));
    const lx = pad + D + 48;
    const lw = W - pad - lx;
    drawWheel(ctx, t, pad + D / 2, y + D / 2, D / 2, d.palette, hue, d.saturation);
    const fs = story ? 32 : 28;
    ctx.font = `600 ${Math.round(fs * 0.6)}px ${FONT}`;
    ctx.fillStyle = t.muted;
    ctx.fillText("HUE", lx, y + fs * 0.9);
    const ly = drawHueLegend(ctx, t, hue, lx, y + fs * 1.5, lw, fs, false);
    ctx.font = `500 ${story ? 21 : 19}px ${FONT}`;
    ctx.fillStyle = t.faint;
    const lines = wrap(ctx, hueNote, lw, 4);
    const ny = Math.min(y + D - lines.length * 27 + 4, ly + 12);
    lines.forEach((ln, i) => ctx.fillText(ln, lx, Math.max(ny, ly) + 22 + i * 27));
    y += D + 38;
  }
  const room2 = footerTop - y - stripBlock - 38;
  y = drawSwatches(ctx, t, sw, pad, y, w, Math.max(80, Math.min(swH, room2 - 70))) + 38;
  drawStrip(ctx, d.strip, t, pad, y, w, stripH, labelSize, d.duration);
  drawFooter(ctx, t, pad, footer, w, 28);
}
