import { describe, expect, it } from "vitest";
import { archetype, hueName, hueSectors, hueVerdict, oklchToHex, pickEven, tickLabel, tickTimes, traitMeters } from "./look";

/** 36 bins with `mass` in the given bins. */
const hist = (bins: Record<number, number>) => Array.from({ length: 36 }, (_, i) => bins[i] ?? 0);

describe("hue colors and names", () => {
  it("converts OKLCh to hex and keeps hue when out of gamut", () => {
    expect(oklchToHex(0, 0, 0)).toBe("#000000");
    expect(oklchToHex(1, 0, 0)).toBe("#ffffff");
    expect(oklchToHex(0.7, 0.15, 200)).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(oklchToHex(0.6, 0.15, 200).slice(i, i + 2), 16));
    expect(g! + b!).toBeGreaterThan(r! * 2); // teal-ish: little red
    // Way past the gamut still returns a valid color, not NaN.
    expect(oklchToHex(0.9, 0.5, 140)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("names hues like the color vocabulary", () => {
    expect(hueName(0)).toBe("rose");
    expect(hueName(30)).toBe("red");
    expect(hueName(175)).toBe("teal");
    expect(hueName(355)).toBe("rose");
  });

  it("folds 36 bins into sectors and names the leading hue", () => {
    const h = hist({ 17: 6, 18: 4, 8: 1 }); // 170–190° teal, 80–90° amber
    const [first, second] = hueSectors(h);
    expect(first?.name).toBe("teal");
    expect(first?.share).toBeCloseTo(10 / 11);
    expect(second?.name).toBe("amber");
    expect(hueSectors(hist({}))).toEqual([]);
  });

  it("phrases the verdict by how dominant the leading hue is", () => {
    expect(hueVerdict(hist({ 17: 9, 8: 1 }))).toMatchObject({ kicker: "mostly", word: "teal" });
    expect(hueVerdict(hist({ 17: 3, 8: 1 }))).toMatchObject({ kicker: "mostly", word: "teal" });
    expect(hueVerdict(hist({ 17: 4, 8: 3, 11: 3, 25: 3 }))).toMatchObject({ kicker: "leaning", word: "teal" });
    expect(hueVerdict(hist({ 17: 1, 8: 1, 11: 1, 25: 1, 30: 1 }))).toMatchObject({ kicker: "a mix of" });
    expect(hueVerdict(hist({ 17: 9 }), 0.5)).toMatchObject({ word: "grey", lead: null });
    expect(hueVerdict([])).toMatchObject({ word: "grey" });
  });
});

describe("archetype", () => {
  const name = (m: Record<string, number>) => archetype(m).name;
  it("follows the rule order", () => {
    expect(name({ saturation: 0.5, brightness: 20, teal_orange: 90 })).toBe("Near monochrome");
    expect(name({ saturation: 8, brightness: 40, teal_orange: 10 })).toBe("Neon dream");
    expect(name({ saturation: 3, brightness: 25, warmth: 2.3, shadows: 75 })).toBe("Firelit");
    expect(name({ saturation: 2, brightness: 28.7, warmth: 0.7 })).toBe("Night owl");
    expect(name({ saturation: 4, brightness: 45, shadows: 70 })).toBe("Night owl");
    expect(name({ saturation: 5, brightness: 60, warmth: 5 })).toBe("Sun-drenched");
    expect(name({ saturation: 5, brightness: 45, warmth: -4 })).toBe("Ice cold");
    expect(name({ saturation: 3, brightness: 40, warmth: -1.6, teal_orange: 80 })).toBe("Cool & clinical");
    expect(name({ saturation: 2.5, brightness: 45, warmth: -0.5, teal_orange: 77 })).toBe("Teal & orange");
    expect(name({ saturation: 2.5, brightness: 45, warmth: -0.5, teal_orange: 70 })).toBe("Balanced eye"); // typical grading
    expect(name({ saturation: 5, brightness: 45, warmth: 0, cut_rate: 18 })).toBe("Restless editor");
    expect(name({ saturation: 5, brightness: 45, warmth: 0, cut_rate: 3 })).toBe("Patient eye");
    expect(name({ saturation: 5, brightness: 65, warmth: 0 })).toBe("Bright & airy");
    expect(name({ saturation: 6, brightness: 45, colorfulness: 50 })).toBe("Rich colorist");
    expect(name({ saturation: 5, brightness: 45, warmth: 0, cut_rate: 9, colorfulness: 30 })).toBe("Balanced eye");
  });

  it("copes with missing measures", () => {
    expect(archetype({}).name).toBe("Balanced eye");
    expect(archetype({ cut_rate: 0 }).key).toBe("balanced"); // no cuts detected is not a patient eye
  });

  it("explains itself with the film's own numbers", () => {
    expect(archetype({ saturation: 5, brightness: 20, shadows: 72.4 }).blurb).toContain("72%");
    expect(archetype({ saturation: 5, brightness: 45, cut_rate: 20 }).blurb).toContain("3.0 seconds");
  });
});

describe("trait meters", () => {
  it("places each measure on a fixed scale and clamps", () => {
    const m = traitMeters({ brightness: 45, warmth: 20, saturation: -3, cut_rate: 15 });
    expect(m.map((t) => t.key)).toEqual(["brightness", "warmth", "saturation", "cut_rate"]);
    expect(m[0]).toMatchObject({ pos: 0.5, word: "mid-tone" });
    expect(m[1]).toMatchObject({ pos: 1, word: "warm" });
    expect(m[2]).toMatchObject({ pos: 0, word: "muted" });
  });

  it("skips what the film doesn't have", () => {
    expect(traitMeters({ brightness: 30 }).map((t) => t.key)).toEqual(["brightness"]);
  });
});

describe("time ticks", () => {
  it("labels hours and minutes for films, minutes and seconds otherwise", () => {
    expect(tickLabel(0, true)).toBe("0:00");
    expect(tickLabel(6720, true)).toBe("1:52");
    expect(tickLabel(125, false)).toBe("2:05");
  });

  it("starts at 0:00, ends at the runtime and stays under the limit", () => {
    const t = tickTimes(6720, 5);
    expect(t[0]).toEqual({ at: 0, label: "0:00" });
    expect(t.at(-1)).toEqual({ at: 1, label: "1:52" });
    expect(t.length).toBeLessThanOrEqual(6);
    expect(t.map((x) => x.label)).toEqual(["0:00", "0:30", "1:00", "1:30", "1:52"]);
    expect(tickTimes(0)).toEqual([]);
  });

  it("drops a round tick that would crowd the end", () => {
    const t = tickTimes(3650);
    expect(t.at(-2)!.at).toBeLessThan(0.92);
  });
});

describe("pickEven", () => {
  it("spreads indices including both ends", () => {
    expect(pickEven(10, 4)).toEqual([0, 3, 6, 9]);
    expect(pickEven(3, 6)).toEqual([0, 1, 2]);
    expect(pickEven(0, 4)).toEqual([]);
    expect(pickEven(9, 1)).toEqual([4]);
  });
});
