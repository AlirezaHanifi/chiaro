import { useEffect, useRef, useState } from "react";
import { type CardFormat, type CardTheme, FORMATS, THEMES } from "../lib/paletteCard";
import { sheetLayout } from "../lib/sheet";
import { makeZip } from "../lib/zip";
import type { DrawOptions } from "../lib/shareCards";
import { Dialog } from "./Dialog";

/** One kind of card the dialog can make. */
export interface ShareCardDef {
  key: string;
  label: string;
  /** Offer "include a frame" (default on when offered). */
  frame?: boolean;
  /** Offer a color count, up to this many. */
  colors?: number;
  file: (format: CardFormat) => string;
  draw: (canvas: HTMLCanvasElement, o: DrawOptions) => Promise<void>;
}

export const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "chiaro";

const FORMAT_KEYS = Object.keys(FORMATS) as CardFormat[];

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/png"));
const save = (b: Blob, name: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

const ratioOf = (f: CardFormat) => FORMATS[f].hint.split(",")[0] as string;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The wording of the summary line: "3 cards × 2 sizes = 6 images". */
export function summaryLine(cards: number, sizes: number): string {
  return `${plural(cards, "card")} × ${plural(sizes, "size")} = ${plural(cards * sizes, "image")}`;
}

/** A card at thumbnail size, drawn with the same function as the preview. */
function Thumb({ card, options }: { card: ShareCardDef; options: DrawOptions }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { format, theme, withFrame, swatches } = options;
  useEffect(() => {
    let stale = false;
    const off = document.createElement("canvas");
    void card.draw(off, { format, theme, withFrame, swatches }).then(() => {
      const c = ref.current;
      if (stale || !c || !off.width) return;
      const k = 220 / off.width;
      c.width = 220;
      c.height = Math.round(off.height * k);
      c.getContext("2d")?.drawImage(off, 0, 0, c.width, c.height);
    });
    return () => {
      stale = true;
    };
  }, [card, format, theme, withFrame, swatches]);
  return <canvas ref={ref} aria-hidden style={{ aspectRatio: `${FORMATS[format].w} / ${FORMATS[format].h}` }} />;
}

const CheckIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
    <path d="M2.5 6.5l2.3 2.3L9.5 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Preview a card, pick the cards and sizes to export, then download (one PNG, or a zip of several),
 * copy or share. Drawn in the browser; nothing is uploaded. */
export function ShareDialog({ title, cards, onClose, initial }: { title: string; cards: ShareCardDef[]; onClose: () => void; initial?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [kind, setKind] = useState(initial ?? cards[0]!.key);
  const card = cards.find((c) => c.key === kind) ?? cards[0]!;
  const [picked, setPicked] = useState<string[]>([card.key]);
  const [format, setFormat] = useState<CardFormat>("post");
  const [sizes, setSizes] = useState<CardFormat[]>(["post"]);
  const [theme, setTheme] = useState<CardTheme>("dark");
  const [withFrame, setWithFrame] = useState(true);
  const [swatches, setSwatches] = useState(Math.min(6, card.colors ?? 6));
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A dialog in a portal sits last in the page, so move focus in and give it back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => before?.focus?.();
  }, []);

  const optionsFor = (c: ShareCardDef, f: CardFormat): DrawOptions => ({ format: f, theme, withFrame: !!c.frame && withFrame, swatches: Math.min(swatches, c.colors ?? 6) });

  useEffect(() => {
    // Draw off-screen and copy over when done, so a slow draw (images, the barcode's data) that was
    // superseded by a newer choice can't paint on top of it.
    let stale = false;
    const off = document.createElement("canvas");
    void card.draw(off, { format, theme, withFrame: !!card.frame && withFrame, swatches: Math.min(swatches, card.colors ?? 6) }).then(() => {
      const c = canvas.current;
      if (stale || !c) return;
      c.width = off.width;
      c.height = off.height;
      c.getContext("2d")?.drawImage(off, 0, 0);
    });
    return () => {
      stale = true;
    };
  }, [card, format, theme, withFrame, swatches]);

  // What gets exported: ticked cards in the order shown, once per ticked size (one size after the
  // other, so each size is a carousel on its own).
  const chosen = cards.filter((c) => picked.includes(c.key));
  const chosenSizes = FORMAT_KEYS.filter((f) => sizes.includes(f));
  const items = chosenSizes.flatMap((f) => chosen.map((c) => ({ card: c, format: f })));
  const many = items.length > 1;
  const none = items.length === 0;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const fileOf = (i: number, c: ShareCardDef, f: CardFormat) => (many ? `${pad2(i + 1)}-${c.key}-${f}.png` : c.file(f));
  const render = async (c: ShareCardDef, f: CardFormat) => {
    const cv = document.createElement("canvas");
    await c.draw(cv, optionsFor(c, f));
    return cv;
  };
  const files = async (): Promise<{ name: string; blob: Blob }[]> => {
    const out: { name: string; blob: Blob }[] = [];
    for (const [i, it] of items.entries()) {
      const b = await toBlob(await render(it.card, it.format));
      if (b) out.push({ name: fileOf(i, it.card, it.format), blob: b });
    }
    return out;
  };
  const guard = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const download = guard(async () => {
    const fs = await files();
    if (fs.length === 0) return;
    if (fs.length === 1) return save(fs[0]!.blob, fs[0]!.name);
    const entries = await Promise.all(fs.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
    save(makeZip(entries), `${slug(title)}.zip`);
    setNote(`${fs.length} images saved in one zip, numbered in the order shown`);
  });

  /** The clipboard holds one image, so several cards are stitched into one sheet (at the size being previewed). */
  const sheet = async (): Promise<Blob | null> => {
    const list = chosen;
    if (list.length === 1) return toBlob(await render(list[0]!, format));
    const cvs = await Promise.all(list.map((c) => render(c, format)));
    const f = FORMATS[format];
    const L = sheetLayout(cvs.length, f.w, f.h, format === "wide");
    const out = document.createElement("canvas");
    out.width = L.width;
    out.height = L.height;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = THEMES[theme].bg;
    ctx.fillRect(0, 0, L.width, L.height);
    cvs.forEach((cv, i) => ctx.drawImage(cv, L.cells[i]!.x, L.cells[i]!.y, L.cardW, L.cardH));
    return toBlob(out);
  };
  const copyImage = guard(async () => {
    try {
      // Hand the clipboard a promise: Safari wants the gesture, and a sheet takes a moment to draw.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": sheet().then((b) => b ?? Promise.reject(new Error("no image"))) })]);
      setNote(
        chosen.length > 1
          ? `The clipboard holds one image, so the ${chosen.length} cards are copied as one sheet${chosenSizes.length > 1 ? ` at the ${FORMATS[format].label} size` : ""}. Use Download for separate files`
          : `Image copied${chosenSizes.length > 1 ? ` at the ${FORMATS[format].label} size` : ""}; paste it into a post or a chat`,
      );
    } catch {
      setNote("This browser can't copy images; use Download");
    }
  });
  const share = guard(async () => {
    const fs = (await files()).map((f) => new File([f.blob], f.name, { type: "image/png" }));
    if (fs.length === 0) return;
    if (!navigator.canShare?.({ files: fs })) {
      setNote(fs.length > 1 ? "This browser can't share that many files at once; use Download (.zip)" : "This browser can't share this image; use Download");
      return;
    }
    try {
      await navigator.share({ files: fs, title });
    } catch {
      /* cancelled */
    }
  });
  const canShareFiles = typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([], "x.png", { type: "image/png" })] });

  const preview = (key: string) => {
    setKind(key);
    // With one card ticked, previewing another moves the tick, so what you see is what you get.
    setPicked((p) => (p.length === 1 ? [key] : p));
  };
  const tick = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  /** Chips toggle a size on or off (one stays on); turning one on also previews it. */
  const toggleSize = (f: CardFormat) => {
    if (!sizes.includes(f)) {
      setSizes([...sizes, f]);
      setFormat(f);
    } else if (sizes.length > 1) {
      const rest = sizes.filter((x) => x !== f);
      setSizes(rest);
      if (format === f) setFormat(FORMAT_KEYS.find((k) => rest.includes(k)) ?? rest[0]!);
    } else {
      setFormat(f);
    }
  };
  const anyFrame = card.frame || chosen.some((c) => c.frame);
  const colorsMax = Math.max(card.colors ?? 0, ...chosen.map((c) => c.colors ?? 0));
  const F = FORMATS[format];

  return (
    <Dialog title={title} onClose={onClose}>
      <button type="button" ref={closeBtn} className="share-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
          <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
      <div className="share-layout">
        <div className="share-stage">
          <div className={`share-preview ${format}`}>
            <canvas ref={canvas} aria-label={`${card.label} card`} />
          </div>
          <p className="faint small share-caption">
            {card.label} · {F.label} {ratioOf(format)} · {F.w}×{F.h} px
          </p>
        </div>
        <div className="share-controls">
          {cards.length > 1 && (
            <section aria-labelledby="share-cards-h">
              <div className="share-sec-head">
                <h3 id="share-cards-h">Cards</h3>
                <span className="faint small" aria-live="polite">
                  {picked.length} of {cards.length} selected
                </span>
                <span className="spacer" />
                <span className="share-links">
                  <button type="button" className="linklike" onClick={() => setPicked(cards.map((c) => c.key))} disabled={picked.length === cards.length}>
                    Select all
                  </button>
                  <span aria-hidden> · </span>
                  <button type="button" className="linklike" onClick={() => setPicked([])} disabled={picked.length === 0}>
                    None
                  </button>
                </span>
              </div>
              <div className="share-tiles">
                {cards.map((c) => {
                  const on = picked.includes(c.key);
                  return (
                    <div key={c.key} className={`share-tile${c.key === card.key ? " shown" : ""}${on ? " on" : ""}`}>
                      <button type="button" className="share-tile-main" aria-pressed={c.key === card.key} aria-label={`Preview ${c.label}`} onClick={() => preview(c.key)}>
                        <Thumb card={c} options={optionsFor(c, format)} />
                        <span className="share-tile-name">{c.label}</span>
                      </button>
                      <button type="button" role="checkbox" aria-checked={on} aria-label={`Include ${c.label}`} className="share-tile-check" onClick={() => tick(c.key)}>
                        {on && <CheckIcon />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          <section aria-labelledby="share-sizes-h">
            <div className="share-sec-head">
              <h3 id="share-sizes-h">Sizes</h3>
              <span className="faint small">The preview shows the last one you chose</span>
            </div>
            <div className="share-chips" role="group" aria-label="Sizes">
              {FORMAT_KEYS.map((f) => (
                <button
                  type="button"
                  key={f}
                  className={`share-chip${sizes.includes(f) ? " on" : ""}${f === format ? " shown" : ""}`}
                  aria-pressed={sizes.includes(f)}
                  title={`${FORMATS[f].w} × ${FORMATS[f].h} px, ${FORMATS[f].hint.split(", ")[1] ?? FORMATS[f].hint}`}
                  onClick={() => toggleSize(f)}
                >
                  {FORMATS[f].label} <span>{ratioOf(f)}</span>
                </button>
              ))}
            </div>
          </section>
          <section aria-labelledby="share-bg-h">
            <div className="share-sec-head">
              <h3 id="share-bg-h">Background</h3>
            </div>
            <div className="seg" role="group" aria-label="Background">
              {(["dark", "light"] as CardTheme[]).map((t) => (
                <button type="button" key={t} className={t === theme ? "on" : ""} aria-pressed={t === theme} onClick={() => setTheme(t)}>
                  {t === "dark" ? "Dark" : "Light"}
                </button>
              ))}
            </div>
            {colorsMax > 4 && (
              <div className="share-opt">
                <span className="faint small">Colors</span>
                <div className="seg" role="group" aria-label="Number of colors">
                  {[4, 5, 6, 8]
                    .filter((n) => n <= colorsMax)
                    .map((n) => (
                      <button type="button" key={n} className={n === swatches ? "on" : ""} aria-pressed={n === swatches} onClick={() => setSwatches(n)}>
                        {n}
                      </button>
                    ))}
                </div>
              </div>
            )}
            {anyFrame && (
              <label className="check">
                <input type="checkbox" checked={withFrame} onChange={(e) => setWithFrame(e.target.checked)} /> Include frames from the film
              </label>
            )}
          </section>
          <div className="share-actions">
            <p className="share-summary" aria-live="polite">
              {summaryLine(chosen.length, chosenSizes.length)}
            </p>
            <button type="button" className="btn primary" onClick={download} disabled={busy || none}>
              {busy ? "Preparing…" : many ? `Download ${items.length} images (.zip)` : "Download PNG"}
            </button>
            <div className="share-actions-row">
              <button type="button" className="btn" onClick={copyImage} disabled={busy || none}>
                {chosen.length > 1 ? "Copy as one image" : "Copy"}
              </button>
              {canShareFiles && (
                <button type="button" className="btn" onClick={share} disabled={busy || none}>
                  Share…
                </button>
              )}
            </div>
            {note && (
              <p className="muted small" role="status">
                {note}
              </p>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

const ShareIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 10V2.5M5 5l3-3 3 3" />
    <path d="M3.5 8.5v4a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-4" />
  </svg>
);

/** The one Share button: a small bordered button with an icon, meant to be the last thing at the
 * right of a panel header (put it in a `.panel-actions` box). Opens the dialog, optionally on a
 * given card. */
export function ShareButton({
  title,
  cards,
  initial,
}: {
  title: string;
  cards: () => ShareCardDef[];
  initial?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="share-btn" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Share as an image">
        <ShareIcon />
        Share
      </button>
      {open && <ShareDialog title={title} cards={cards()} initial={initial} onClose={() => setOpen(false)} />}
    </>
  );
}
