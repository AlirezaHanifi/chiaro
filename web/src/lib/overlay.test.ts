import { describe, expect, it } from "vitest";
import { groupingOf, groupLegend, highlightIds, planOverlay, toggleHighlight } from "./overlay";

const vals = (v: number) => Array.from({ length: 30 }, () => v);
const eps = (season: number, n: number, base: number) =>
  Array.from({ length: n }, (_, i) => ({ id: season * 100 + i + 1, title: `Night Show S0${season}E0${i + 1}`, values: vals(base + i) }));

describe("overlay color plan", () => {
  it("colors up to three titles by position", () => {
    const items = eps(1, 3, 10);
    const p = planOverlay(items, { mode: "film" });
    expect(p.crowded).toBe(false);
    expect(p.slot).toEqual([0, 1, 2]);
    expect(p.median).toBeNull();
  });

  it("colors only the highlighted titles, in highlight order, when crowded", () => {
    const items = eps(1, 6, 10);
    const p = planOverlay(items, { mode: "film", highlighted: [105, 102] });
    expect(p.crowded).toBe(true);
    expect(p.slot).toEqual([null, 1, null, null, 0, null]);
    expect(p.highlighted).toEqual([105, 102]);
    expect(p.median).toHaveLength(120);
    expect(planOverlay(items, { mode: "film" }).slot.every((s) => s == null)).toBe(true);
  });

  it("drops highlighted ids that are not on the chart and keeps the latest three", () => {
    expect(highlightIds([9, 1, 2, 3, 4], [1, 2, 3, 4])).toEqual([2, 3, 4]);
    expect(highlightIds([1, 1, 2], [1, 2])).toEqual([1, 2]);
    expect(toggleHighlight([1, 2, 3], 4)).toEqual([2, 3, 4]);
    expect(toggleHighlight([1, 2], 1)).toEqual([2]);
  });

  it("adds a hovered title only when a slot is free, after the highlighted ones", () => {
    const items = eps(1, 6, 10);
    expect(planOverlay(items, { mode: "film", highlighted: [101], transient: 104 }).slot).toEqual([0, null, null, 1, null, null]);
    expect(planOverlay(items, { mode: "film", highlighted: [101, 102, 103], transient: 104 }).slot[3]).toBeNull();
  });

  it("groups by season, three colors then 'other'", () => {
    const items = [...eps(1, 3, 10), ...eps(2, 3, 20), ...eps(3, 2, 30), ...eps(4, 2, 40), ...eps(5, 1, 50)];
    expect(groupingOf(items)).toBe("season");
    const p = planOverlay(items, { mode: "group", highlighted: [101] });
    expect(p.groups.map((g) => g.slot)).toEqual([0, 1, 2, null, null]);
    expect(p.groups[1]!.members).toEqual([3, 4, 5]);
    expect(p.tint.slice(0, 4)).toEqual([0, 0, 0, 1]);
    expect(p.tint[p.tint.length - 1]).toBeNull();
    expect(p.slot.every((s) => s == null)).toBe(true);
    // The season median is the median of its own episodes.
    expect(p.groups[0]!.median[60]).toBe(11);
    expect(groupLegend(p.groups, "season").map((l) => l.label)).toEqual([
      "Season 1 · 3 episodes",
      "Season 2 · 3 episodes",
      "Season 3 · 2 episodes",
      "Seasons 4 to 5 · 3 episodes",
    ]);
  });

  it("falls back to each film when there is nothing to group", () => {
    const items = eps(1, 5, 10);
    expect(groupingOf(items)).toBeNull();
    expect(planOverlay(items, { mode: "group" }).mode).toBe("film");
  });

  it("groups by show when there are two shows", () => {
    const items = [...eps(1, 2, 10), { id: 900, title: "Other Show S01E01", values: vals(5) }];
    expect(groupingOf(items)).toBe("show");
    expect(planOverlay(items, { mode: "group" }).groups.map((g) => g.label)).toEqual(["Night Show", "Other Show"]);
  });
});
