import { describe, expect, it } from "vitest";
import type { TrendPoint } from "../api";
import { aggregateShows, categorize, dotsOf, fitFor, fitSentence, isClear, linearFit, pickDefaultX, pickLabels, plotDomains, rText, yearTicks } from "./patterns";

const pt = (id: number, o: Partial<TrendPoint> = {}): TrendPoint => ({
  id, title: `Film ${id}`, year: 2000, value: 50, p10: null, p90: null, x: 2000, show: null, season: null, episode: null, episode_title: null, group_id: null, directors: [], ...o,
});
const keys = ["brightness", "contrast", "cut_rate", "shot_length"];

describe("default x", () => {
  it("uses release year when the titles span five years or more", () => {
    expect(pickDefaultX([1980, 1990, 2001], keys, "brightness")).toBe("year");
    expect(pickDefaultX([2000, 2005], keys, "brightness")).toBe("year");
  });
  it("falls back to shot length, then cutting rate, then the first other measure", () => {
    expect(pickDefaultX([2020, 2020, 2021, null], keys, "brightness")).toBe("shot_length");
    expect(pickDefaultX([2020], keys, "shot_length")).toBe("cut_rate");
    expect(pickDefaultX([], ["brightness", "contrast"], "brightness")).toBe("contrast");
  });
});

describe("one dot per show", () => {
  const eps = [
    pt(1, { show: "Night Show", group_id: 7, value: 10, x: 4, year: 2020, directors: ["A"] }),
    pt(2, { show: "Night Show", group_id: 7, value: 30, x: 8, year: 2020, directors: ["A", "B"] }),
    pt(3, { show: "Night Show", group_id: 7, value: 20, x: 6, year: 2021, directors: ["B"] }),
    pt(4, { title: "Heat", value: 60, x: 1995, year: 1995 }),
  ];
  it("takes the median of value and x and keeps loose films as they are", () => {
    const dots = aggregateShows(eps);
    expect(dots).toHaveLength(2);
    expect(dots[0]).toMatchObject({ title: "Night Show", value: 20, x: 6, n: 3, isShow: true, groupId: 7 });
    expect(dots[0]!.directors[0]).toBe("A");
    expect(dots[1]).toMatchObject({ title: "Heat", n: 1, isShow: false });
    expect(dotsOf(eps, false)).toHaveLength(4);
  });
  it("recomputes the fit over the dots, but trusts the server's for every title", () => {
    const server = { n: 4, r: 0.5, slope: 1, intercept: 0 };
    expect(fitFor({ fit: server }, dotsOf(eps, false), false)).toBe(server);
    expect(fitFor({ fit: server }, dotsOf(eps, true), true)?.n).toBe(2);
  });
  it("counts a show once per episode when ranking colors", () => {
    const pts = [...eps, pt(5, { show: "Other", group_id: 9, directors: ["Z"] })];
    const { names } = categorize(aggregateShows(pts), "show");
    expect(names[0]).toBe("Night Show");
  });
});

describe("fit", () => {
  it("finds a perfect line and a flat one", () => {
    const f = linearFit([1, 2, 3, 4], [2, 4, 6, 8])!;
    expect(f.r).toBeCloseTo(1);
    expect(f.slope).toBeCloseTo(2);
    expect(linearFit([1, 2, 3], [5, 5, 5])).toBeNull();
    expect(linearFit([1], [1])).toBeNull();
  });
  it("is clear only from five dots and |r| of 0.3", () => {
    expect(isClear({ n: 5, r: -0.3, slope: 1, intercept: 0 })).toBe(true);
    expect(isClear({ n: 4, r: 0.9, slope: 1, intercept: 0 })).toBe(false);
    expect(isClear({ n: 50, r: 0.29, slope: 1, intercept: 0 })).toBe(false);
    expect(isClear(null)).toBe(false);
  });
});

describe("sentence", () => {
  const b = { name: "Brightness" };
  const cr = { name: "Cutting rate" };
  const base = { y: "cut_rate", yDef: cr, x: "brightness", xDef: b };
  it("reads a strong negative link between two measures", () => {
    expect(fitSentence({ ...base, fit: { n: 50, r: -0.62, slope: -1, intercept: 0 } })).toBe("Darker titles tend to be faster-cut (r = −0.62 over 50 titles).");
  });
  it("reads a positive link from the other end", () => {
    expect(fitSentence({ ...base, fit: { n: 12, r: 0.5, slope: 1, intercept: 0 }, unit: "shows" })).toBe("Brighter shows tend to be faster-cut (r = 0.50 over 12 shows).");
  });
  it("says so when there is no clear link", () => {
    expect(fitSentence({ y: "shot_length", yDef: { name: "Median shot length" }, x: "brightness", xDef: b, fit: { n: 40, r: 0.08, slope: 0, intercept: 0 } })).toBe(
      "No clear link between brightness and median shot length (r = 0.08).",
    );
  });
  it("reads change over the years", () => {
    expect(fitSentence({ y: "brightness", yDef: b, x: "year", xDef: undefined, fit: { n: 30, r: -0.4, slope: -0.2, intercept: 0 } })).toBe("Titles from later years tend to be darker (r = −0.40 over 30 titles).");
    expect(fitSentence({ y: "brightness", yDef: b, x: "year", xDef: undefined, fit: { n: 30, r: 0.1, slope: 0.1, intercept: 0 } })).toBe("No clear change in brightness over the years (r = 0.10).");
  });
  it("uses a plain frame for measures without special wording, and handles too few dots", () => {
    expect(fitSentence({ y: "brightness", yDef: b, x: "grain", xDef: { name: "Grain" }, fit: { n: 20, r: 0.7, slope: 1, intercept: 0 } })).toBe("Titles that are high in grain tend to be brighter (r = 0.70 over 20 titles).");
    expect(fitSentence({ ...base, fit: { n: 3, r: 0.9, slope: 1, intercept: 0 } })).toContain("too few");
    expect(fitSentence({ ...base, fit: null })).toBe("");
    expect(rText(-0.5)).toBe("−0.50");
  });
});

describe("axes and labels", () => {
  it("snaps a long year span to decades and a short one to the years", () => {
    const long = plotDomains([{ x: 1962, value: 1 }, { x: 2011, value: 3 }], { xIsYear: true, ySigned: false, xSigned: false });
    expect(long.x).toEqual([1960, 2020]);
    const short = plotDomains([{ x: 2020, value: 1 }, { x: 2023, value: 3 }], { xIsYear: true, ySigned: false, xSigned: false });
    expect(short.x).toEqual([2019, 2025]);
    expect(yearTicks(1960, 2020, 5)).toEqual([1960, 1980, 2000, 2020]);
  });
  it("drops labels that would collide or leave the plot", () => {
    const keep = pickLabels(
      [
        { x: 50, y: 50, text: "Alpha" },
        { x: 52, y: 52, text: "Beta" },
        { x: 190, y: 90, text: "Gamma" },
        { x: 100, y: 200, text: "Out" },
      ],
      200,
      100,
    );
    expect(keep).toEqual([0, 2]);
  });
});
