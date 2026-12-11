import { describe, expect, it } from "vitest";
import { directorSlots, filmColors, firstSentence, labelStride, measureRows, memberDomain, memberLabel, membersTitle, pacingEnd, seasonPosition, spansSeasons } from "./chartCards";

describe("chart card helpers", () => {
  it("fits measure rows and drops the ones that would not fit", () => {
    expect(measureRows(12, 1000, 1, 56, 96)).toMatchObject({ shown: 12, perCol: 12 });
    expect(measureRows(12, 1000, 1, 56, 96).rowH).toBeCloseTo(83.3, 1);
    expect(measureRows(30, 1000, 1, 56, 96)).toMatchObject({ shown: 17, perCol: 17 });
    expect(measureRows(12, 600, 2, 56, 96)).toMatchObject({ shown: 12, perCol: 6, rowH: 96 });
    expect(measureRows(0, 600, 2, 56, 96).shown).toBe(0);
  });

  it("gives three films a color slot and the rest the neutral", () => {
    const c = filmColors(5, { theme: "dark" }, "#777777");
    expect(new Set(c.slice(0, 3)).size).toBe(3);
    expect(c.slice(3)).toEqual(["#777777", "#777777"]);
    expect(filmColors(2, { theme: "light" }, "#777")).toHaveLength(2);
  });

  it("reads the first sentence of a direction text", () => {
    expect(firstSentence("Higher is lighter. 0 is black, 100 is white.")).toBe("Higher is lighter.");
    expect(firstSentence("Higher is warmer")).toBe("Higher is warmer");
  });

  it("stops pacing at the credits when there are any", () => {
    expect(pacingEnd(7200, 6800)).toBe(6800);
    expect(pacingEnd(7200, null)).toBe(7200);
    expect(pacingEnd(7200, 9000)).toBe(7200);
  });

  it("labels members by episode code, else year", () => {
    expect(memberLabel({ title: "Night Show S02E05", year: 2020 })).toBe("E05");
    expect(memberLabel({ title: "Heat", year: 1995 })).toBe("1995");
    expect(memberLabel({ title: "Heat", year: null })).toBe("?");
    expect(memberLabel({ title: "Night Show S02E05", year: 2020 }, true)).toBe("S02E05");
    expect(spansSeasons([{ title: "A S01E01" }, { title: "A S02E01" }])).toBe(true);
    expect(spansSeasons([{ title: "A S01E01" }, { title: "A S01E02" }, { title: "Heat" }])).toBe(false);
  });

  it("thins x labels so they never collide", () => {
    expect(labelStride(8, 800, 60)).toBe(1);
    expect(labelStride(24, 800, 60)).toBe(2);
    expect(labelStride(0, 800, 60)).toBe(1);
  });

  it("gives the three most frequent directors a slot and the rest none", () => {
    const { slot, names } = directorSlots(["A", "B", "A", "C", "D", null, "A", "B"]);
    expect(names).toEqual(["A", "B", "C"]);
    expect(slot).toEqual([0, 1, 0, 2, null, null, 0, 1]);
  });

  it("keeps the member domain inside the measure's range", () => {
    const [lo, hi] = memberDomain([2, 5, 9], { signed: false, range: [0, 100] });
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeGreaterThanOrEqual(9);
    expect(memberDomain([-4, 6], { signed: true, range: [-100, 100] })[0]).toBeLessThanOrEqual(-4);
  });

  it("places a season median on the shared range", () => {
    expect(seasonPosition({ range: [0, 100] }, 25)).toBe(0.25);
    expect(seasonPosition({ range: [-50, 50] }, 0)).toBe(0.5);
    expect(seasonPosition({ range: [0, 100] }, 140)).toBe(1);
    expect(seasonPosition({ range: [3, 3] }, 3)).toBe(0);
  });

  it("names a season level heading", () => {
    expect(membersTitle({ name: "Night Show", series: true, season: 2 })).toBe("Night Show · Season 2");
    expect(membersTitle({ name: "Night Show", series: true, season: null })).toBe("Night Show");
  });
});
