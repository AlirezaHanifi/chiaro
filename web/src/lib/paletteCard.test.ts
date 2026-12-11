import { describe, expect, it } from "vitest";
import { cardSwatches, fileName, fitBox, inkOn, luminance } from "./paletteCard";

const sw = (hex: string, share: number) => ({ hex, share, name: hex });

describe("palette card helpers", () => {
  it("measures luminance and picks readable ink", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance("#ffffff")).toBeCloseTo(1);
    expect(inkOn("#f0e6d0")).toContain("0,0,0");
    expect(inkOn("#1a2b3c")).toContain("255,255,255");
  });

  it("keeps the most prominent colors and orders them dark to light", () => {
    const out = cardSwatches([sw("#ffffff", 0.1), sw("#000000", 0.5), sw("#808080", 0.3), sw("#ff0000", 0.01)], 3);
    expect(out.map((s) => s.hex)).toEqual(["#000000", "#808080", "#ffffff"]);
  });

  it("names the file after the film", () => {
    const d = { title: "Amélie: Part II", year: 2001, directors: [], palette: [], strip: [], frame: null };
    expect(fileName(d, "story")).toBe("amelie-part-ii-2001-palette-story.png");
  });

  it("fits an image inside a box without cropping", () => {
    const wide = fitBox(1920, 800, 900, 400); // 2.4:1 into a 900 x 400 box: width is the limit
    expect(wide.w).toBeCloseTo(900);
    expect(wide.h).toBeCloseTo(375);
    const tall = fitBox(1000, 1500, 900, 400); // narrower than 1:1: height is the limit
    expect(tall.h).toBeCloseTo(400);
    expect(tall.w).toBeCloseTo(266.67, 1);
    for (const f of [wide, tall]) expect(f.w / f.h).toBeCloseTo(f === wide ? 2.4 : 1000 / 1500, 5);
  });

  it("scales small images up to the box and survives missing sizes", () => {
    expect(fitBox(100, 50, 400, 400)).toEqual({ w: 400, h: 200 });
    expect(fitBox(0, 0, 300, 120)).toEqual({ w: 300, h: 120 });
  });
});
