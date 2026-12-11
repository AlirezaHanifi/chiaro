import { describe, expect, it } from "vitest";
import type { Mood } from "../api";
import { cutRate, dominantMood, leadMood, median, openCloseSentence, pacingSentences, shotStats } from "./pacing";

function mood(name: string, series: number[]): Mood {
  return { name, palette: [], share: 0, series, peak: 0 };
}

/** A 3600 s film: a cut every 10 s, except a flurry (one a second) from 1800 to 1860 s. */
function film() {
  const cuts: number[] = [];
  for (let t = 5; t < 3600; t += 10) if (t < 1800 || t >= 1860) cuts.push(t);
  for (let t = 1800; t < 1860; t += 1) cuts.push(t + 0.5);
  return cuts.sort((a, b) => a - b);
}

describe("cutRate", () => {
  it("is about 6 a minute for a cut every 10 s, also at the ends", () => {
    const cuts = Array.from({ length: 360 }, (_, i) => i * 10 + 5);
    const r = cutRate(cuts, 3600, 120);
    expect(r).toHaveLength(120);
    for (const i of [0, 1, 60, 118, 119]) expect(r[i]).toBeGreaterThan(5);
    for (const i of [0, 60, 119]) expect(r[i]).toBeLessThan(7);
  });
  it("peaks where the cutting is dense", () => {
    const r = cutRate(film(), 3600, 240);
    const top = r.indexOf(Math.max(...r));
    expect(((top + 0.5) / 240) * 3600).toBeGreaterThan(1780);
    expect(((top + 0.5) / 240) * 3600).toBeLessThan(1880);
  });
  it("is empty for no runtime and zero for no cuts", () => {
    expect(cutRate([1, 2], 0)).toEqual([]);
    expect(cutRate([], 600, 10).every((v) => v === 0)).toBe(true);
  });
});

describe("median", () => {
  it("handles odd, even and empty", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("moods over time", () => {
  const a = mood("amber & brown", [1, 1, 0, 0, 0.2, 0, 0, 0, 0, 0, 0, 0]);
  const b = mood("steel blue", [0, 0, 1, 1, 0.8, 1, 1, 1, 1, 1, 1, 1]);
  it("finds the lead mood per bin and over a range", () => {
    expect(leadMood([a, b], 0)).toBe(0);
    expect(leadMood([a, b], 5)).toBe(1);
    expect(leadMood([mood("x", [0])], 0)).toBe(-1);
    expect(dominantMood([a, b], 0, 3)).toBe(0);
  });
  it("describes the opening and the end", () => {
    const m = [mood("amber & brown", Array(20).fill(0).map((_, i) => (i < 10 ? 1 : 0))), mood("steel blue", Array(20).fill(0).map((_, i) => (i < 10 ? 0 : 1)))];
    expect(openCloseSentence(m)).toBe("Opens in amber & brown, ends in steel blue.");
    expect(openCloseSentence([m[0] as Mood])).toBeNull();
  });
});

describe("pacingSentences", () => {
  const moods = [mood("amber & brown", Array(100).fill(1).map((_, i) => (i < 50 ? 1 : 0))), mood("teal & charcoal", Array(100).fill(0).map((_, i) => (i < 50 ? 0 : 1)))];
  it("says pacing needs the deep analysis for survey films", () => {
    const s = pacingSentences({ cuts: null, duration: 3600, moods: [], deep: false });
    expect(s).toEqual(["Shot pacing appears after the deep analysis."]);
  });
  it("names the quickest stretch and the mood there", () => {
    const s = pacingSentences({ cuts: film(), duration: 3600, moods, deep: true });
    expect(s[0]).toMatch(/^Cutting is quickest around 30:\d\d \(about \d+ cuts a minute, /);
    expect(s[0]).toContain("in a teal & charcoal stretch");
    expect(s.at(-1)).toBe("Opens in amber & brown, ends in teal & charcoal.");
  });
  it("skips pacing claims when cuts are too few", () => {
    const s = pacingSentences({ cuts: [10, 20, 30], duration: 3600, moods, deep: true });
    expect(s).toEqual(["Opens in amber & brown, ends in teal & charcoal."]);
  });
  it("reports a steady film as steady", () => {
    const cuts = Array.from({ length: 360 }, (_, i) => i * 10 + 5);
    expect(pacingSentences({ cuts, duration: 3600, moods: [], deep: true })).toEqual(["Shot length stays steady through the film."]);
  });
  it("describes the slow stretch in seconds per shot", () => {
    const cuts: number[] = [];
    for (let t = 5; t < 3600; t += 10) if (t < 1800 || t >= 2400) cuts.push(t);
    for (let t = 1800; t < 2400; t += 60) cuts.push(t);
    const s = pacingSentences({ cuts, duration: 3600, moods: [], deep: true });
    expect(s.join(" ")).toMatch(/It slows down most around (2[0-9]|3[0-9]):\d\d: shots there last about \d+ s\./);
  });
});

describe("shotStats", () => {
  it("counts shots and takes the median shot length", () => {
    const s = shotStats([10, 20, 40], 100);
    expect(s?.shots).toBe(4);
    expect(s?.medianLength).toBe(15); // lengths 10, 10, 20, 60
  });

  it("ignores cuts outside the measured film and says nothing without cuts", () => {
    expect(shotStats([10, 150], 100)?.shots).toBe(2);
    expect(shotStats([], 100)).toBeNull();
    expect(shotStats(null, 100)).toBeNull();
  });
});
