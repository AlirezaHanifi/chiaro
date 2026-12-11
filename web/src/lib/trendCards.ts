/** The Patterns share card: the scatter the view shows (a measure against release year or another
 * measure), its fit line and the sentence that reads it, in the same look as the other cards.
 * Chart rules (docs/DESIGN.md §4): one y-axis, text in ink colors, a legend for two or more
 * series, at most three categorical colors plus a neutral "other". */
import type { MetricDef, Trends } from "../api";
import { drawLegend, type LegendItem, slotColors } from "./chartCards";
import { metricValue, unitLabel } from "./format";
import { type ColorBy, type Dot, categorize, fitSegment, fitSentence, type Fit, isClear, pickLabels, plotDomains, yearTicks } from "./patterns";
import { drawFooter, FONT, MONO, wrap } from "./paletteCard";
import { linear, ticks } from "./scale";
import { type DrawOptions, heading, setup } from "./shareCards";

export interface PatternsInput {
  dots: Dot[];
  y: string;
  yDef: MetricDef | undefined;
  /** "year" or a measure key. */
  x: string;
  xDef: MetricDef | undefined;
  fit: Fit | null;
  colorBy: ColorBy;
  perShow: boolean;
  decades: Trends["decades"];
}

const CAT_LABEL: Record<ColorBy, string> = { none: "", show: "show", director: "director", decade: "decade" };

export async function drawPatternsCard(canvas: HTMLCanvasElement, d: PatternsInput, o: DrawOptions): Promise<void> {
  const { ctx, t, W, H } = setup(canvas, o);
  const wide = o.format === "wide";
  const story = o.format === "story";
  const pad = wide ? 64 : 72;
  const w = W - pad * 2;
  const footerY = H - pad;
  const footerTop = footerY - 50;
  const isYear = d.x === "year";
  const yName = d.yDef?.name ?? d.y.replace(/_/g, " ");
  const xName = isYear ? "release year" : (d.xDef?.name ?? d.x.replace(/_/g, " ")).toLowerCase();
  const unit = d.perShow ? "shows" : "titles";
  const hSize = wide ? 50 : story ? 66 : 58;
  let y = heading(ctx, t, "patterns", `${yName} and ${xName}`, `${d.dots.length} ${unit}, one dot each`, pad, pad, w, hSize) + 14;

  const sentence = fitSentence({ y: d.y, yDef: d.yDef, x: d.x, xDef: d.xDef, fit: d.fit, unit });
  if (sentence) {
    const size = wide ? 24 : 28;
    ctx.font = `600 ${size}px ${FONT}`;
    ctx.fillStyle = t.ink;
    const lines = wrap(ctx, sentence, w, 3);
    lines.forEach((ln, i) => ctx.fillText(ln, pad, y + size * (i + 1) * 1.25));
    y += size * lines.length * 1.25 + size * 0.5;
  }

  const colors = slotColors(o);
  const { slot, names } = categorize(d.dots, d.colorBy);
  const clear = isClear(d.fit);
  const items: LegendItem[] = names.map((n, i) => ({ label: n, color: colors[i] as string, kind: "dot" }));
  if (d.colorBy !== "none") {
    if (slot.some((s) => s == null)) items.push({ label: names.length ? `other or no ${CAT_LABEL[d.colorBy]}` : `no ${CAT_LABEL[d.colorBy]}`, color: t.faint, kind: "dot" });
  } else items.push({ label: d.perShow ? "a show" : "a title", color: t.ink, kind: "dot" });
  if (clear) items.push({ label: "trend line", color: t.ink, kind: "dash" });
  if (isYear && d.decades.length) items.push({ label: "decade median", color: t.muted, kind: "line" });
  const legendSize = wide ? 19 : 22;
  y = drawLegend(ctx, t, items, pad, y + legendSize * 1.2, w, legendSize) + 4;

  // Plot area: y labels in a gutter, x labels and the x name underneath.
  const font = wide ? 17 : 20;
  const gutter = 78;
  const px = pad + gutter;
  const pw = w - gutter - 6;
  const py = y + font;
  const ph = footerTop - py - font * 3.2;
  const dom = plotDomains(d.dots, { xIsYear: isYear, ySigned: !!d.yDef?.signed, xSigned: !!d.xDef?.signed });
  const sx = linear(dom.x, [px, px + pw]);
  const sy = linear(dom.y, [py + ph, py]);
  const xAt = (v: number) => sx(isYear ? v + 0.5 : v);

  ctx.font = `500 ${font}px ${MONO}`;
  ctx.lineWidth = 1.5;
  for (const v of ticks(dom.y[0], dom.y[1], 4)) {
    ctx.strokeStyle = t.line;
    ctx.beginPath();
    ctx.moveTo(px, sy(v));
    ctx.lineTo(px + pw, sy(v));
    ctx.stroke();
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.fillText(metricValue(d.yDef, v).replace(/\.0(%?)$/, "$1"), px - 12, sy(v) + font * 0.35);
  }
  const xTicks = isYear ? yearTicks(dom.x[0], dom.x[1], 7) : ticks(dom.x[0], dom.x[1], 5);
  ctx.textAlign = "center";
  ctx.fillStyle = t.muted;
  for (const v of xTicks) ctx.fillText(isYear ? String(v) : metricValue(d.xDef, v).replace(/\.0(%?)$/, "$1"), sx(v), py + ph + font * 1.5);
  ctx.font = `500 ${font}px ${FONT}`;
  const yUnit = d.yDef ? unitLabel(d.yDef) : "";
  const xUnit = !isYear && d.xDef ? unitLabel(d.xDef) : "";
  ctx.textAlign = "left";
  ctx.fillText(`↑ ${yName}${yUnit ? `, ${yUnit}` : ""}`, px, py - font * 0.5);
  ctx.textAlign = "right";
  ctx.fillText(`${isYear ? "Release year" : (d.xDef?.name ?? d.x)}${xUnit ? `, ${xUnit}` : ""} →`, px + pw, py + ph + font * 2.9);
  ctx.textAlign = "left";

  // Decade bands under the dots.
  if (isYear) {
    for (const dec of d.decades) {
      // A decade the year axis only partly covers is cut at the plot's edges.
      const x0 = Math.max(px, sx(dec.decade)) + 2;
      const x1 = Math.min(px + pw, sx(dec.decade + 10)) - 2;
      if (x1 <= x0) continue;
      ctx.fillStyle = t.muted;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(x0, sy(dec.p75), x1 - x0, Math.max(2, sy(dec.p25) - sy(dec.p75)));
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = t.muted;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x0, sy(dec.median));
      ctx.lineTo(x1, sy(dec.median));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(px - 4, py - 6, pw + 8, ph + 12);
  ctx.clip();
  if (clear && d.fit) {
    const seg = fitSegment(d.fit, d.dots.map((p) => p.x));
    if (seg) {
      ctx.strokeStyle = t.ink;
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(xAt(seg[0][0]), sy(seg[0][1]));
      ctx.lineTo(xAt(seg[1][0]), sy(seg[1][1]));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // Neutral dots first, so the colored ones stay on top.
  const r = wide ? 8 : 10;
  const order = d.dots.map((_, i) => i).sort((a, b) => Number(slot[a] != null) - Number(slot[b] != null));
  for (const i of order) {
    const p = d.dots[i] as Dot;
    const s = slot[i];
    ctx.beginPath();
    ctx.arc(xAt(p.x), sy(p.value), r, 0, Math.PI * 2);
    ctx.fillStyle = s != null ? (colors[s] as string) : d.colorBy === "none" ? t.ink : t.faint;
    ctx.globalAlpha = s != null ? 0.95 : d.colorBy === "none" ? 0.8 : 0.7;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = t.bg;
    ctx.stroke();
  }
  ctx.restore();

  // Show names beside their dots, where they fit.
  if (d.perShow) {
    const lf = wide ? 17 : 19;
    ctx.font = `500 ${lf}px ${FONT}`;
    const cands = d.dots.map((p) => ({ x: xAt(p.x) - px, y: sy(p.value) - py, text: p.title.length > 22 ? `${p.title.slice(0, 21)}…` : p.title }));
    const keep = pickLabels(cands, pw, ph, lf * 0.56, lf * 1.25, r);
    ctx.fillStyle = t.ink;
    for (const i of keep) {
      const c = cands[i] as (typeof cands)[number];
      const flip = c.x + r + 4 + c.text.length * lf * 0.56 > pw;
      ctx.textAlign = flip ? "right" : "left";
      ctx.fillText(c.text, px + c.x + (flip ? -r - 4 : r + 4), py + c.y + lf * 0.35);
    }
    ctx.textAlign = "left";
  }

  drawFooter(ctx, t, pad, footerY, w, wide ? 24 : 28, d.perShow ? "each dot is a show" : "each dot is a title");
}
