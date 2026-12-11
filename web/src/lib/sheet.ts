/** Layout for stitching several cards of one size into a single sheet image. */

export interface SheetLayout {
  cols: number;
  rows: number;
  /** Final pixel size of the sheet. */
  width: number;
  height: number;
  /** Scale applied to the cards so the sheet stays within `maxSide` pixels. */
  scale: number;
  /** Top-left of each card, in the sheet's pixels, in order. */
  cells: { x: number; y: number }[];
  cardW: number;
  cardH: number;
}

/** Portrait cards sit side by side (a row of up to three, then a square-ish grid); wide cards stack
 * in at most two columns. */
export function sheetColumns(n: number, wide: boolean): number {
  if (n <= 1) return 1;
  if (wide) return n <= 2 ? 1 : 2;
  return n <= 3 ? n : Math.ceil(Math.sqrt(n));
}

export function sheetLayout(n: number, cw: number, ch: number, wide: boolean, gap = 48, maxSide = 8192): SheetLayout {
  const cols = sheetColumns(n, wide);
  const rows = Math.max(1, Math.ceil(n / cols));
  const fullW = gap + cols * (cw + gap);
  const fullH = gap + rows * (ch + gap);
  const scale = Math.min(1, maxSide / Math.max(fullW, fullH));
  const g = Math.floor(gap * scale);
  const cardW = Math.floor(cw * scale);
  const cardH = Math.floor(ch * scale);
  const cells = Array.from({ length: n }, (_, i) => ({
    x: g + (i % cols) * (cardW + g),
    y: g + Math.floor(i / cols) * (cardH + g),
  }));
  return { cols, rows, width: g * (cols + 1) + cols * cardW, height: g * (rows + 1) + rows * cardH, scale, cells, cardW, cardH };
}
