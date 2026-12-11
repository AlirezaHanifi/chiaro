import { describe, expect, it } from "vitest";
import { axisLabels, capIds, compareHref, fullEpisodeLabel, mergeIds, multiSeason, seasonRuns } from "./episodes";

const ep = (s: number, e: number) => ({ title: `Night Show S${String(s).padStart(2, "0")}E${String(e).padStart(2, "0")}`, year: 2020 });
const show = [1, 2, 3].flatMap((s) => Array.from({ length: 10 }, (_, e) => ep(s, e + 1)));

describe("episode helpers", () => {
  it("caps ids and reports what was left out", () => {
    const ids = Array.from({ length: 45 }, (_, i) => i + 1);
    expect(capIds(ids)).toMatchObject({ dropped: 5 });
    expect(capIds(ids).ids).toHaveLength(40);
    expect(compareHref([3, 4])).toBe("/compare?ids=3,4");
    expect(mergeIds([1, 2], [2, 3, 4], 3)).toEqual({ ids: [1, 2, 3], dropped: 1 });
  });

  it("finds the season runs", () => {
    expect(seasonRuns(show)).toEqual([
      { season: 1, start: 0, end: 9 },
      { season: 2, start: 10, end: 19 },
      { season: 3, start: 20, end: 29 },
    ]);
    expect(multiSeason(show)).toBe(true);
    expect(multiSeason(show.slice(0, 10))).toBe(false);
  });

  it("labels season starts and thins episode codes between them", () => {
    const labels = axisLabels(show, 300); // 10 px per episode
    expect(labels.filter((l) => l.major).map((l) => [l.index, l.text])).toEqual([
      [0, "S1"],
      [10, "S2"],
      [20, "S3"],
    ]);
    const minor = labels.filter((l) => !l.major);
    expect(minor.length).toBeGreaterThan(0);
    expect(minor.length).toBeLessThan(15);
    // No two printed labels closer than the label width.
    const xs = labels.map((l) => l.index * 10);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(30);
  });

  it("prints every code for one short season", () => {
    expect(axisLabels(show.slice(0, 8), 800).map((l) => l.text)).toEqual(["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E08"]);
  });

  it("writes the full code for tooltips", () => {
    expect(fullEpisodeLabel({ title: "Night Show S02E05", episode_title: "Pilot" })).toBe("S02E05 · Pilot");
    expect(fullEpisodeLabel({ title: "Heat" })).toBe("Heat");
  });
});
