import { describe, expect, it } from "vitest";
import { assignSlots, inkOn } from "./color";
import { filmsApiQuery, parseIds, parseLibraryQuery } from "./filters";
import { clock, metricValue, num, relativeTime, runtime } from "./format";
import { extent, linear, nearestIndex, niceDomain, ticks } from "./scale";

describe("format", () => {
  it("formats clock times and runtimes", () => {
    expect(clock(95)).toBe("1:35");
    expect(clock(5025.4)).toBe("1:23:45");
    expect(clock(null)).toBe("–");
    expect(runtime(7384)).toBe("2 h 3 min");
    expect(runtime(2700)).toBe("45 min");
  });

  it("chooses digits by magnitude and signs signed metrics", () => {
    expect(num(123.456)).toBe("123");
    expect(num(12.345)).toBe("12.3");
    expect(num(1.2345)).toBe("1.23");
    const warmth = { signed: true, unit: "b×100" } as never;
    expect(metricValue(warmth, -2.34)).toBe("−2.3");
    expect(metricValue(warmth, 2)).toBe("+2.0");
    expect(metricValue({ signed: false, unit: "%" } as never, 41.26)).toBe("41.3%");
  });

  it("describes relative times", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(relativeTime("2026-01-01T11:59:50+00:00", now)).toBe("just now");
    expect(relativeTime("2026-01-01T11:00:00+00:00", now)).toBe("1 h ago");
    expect(relativeTime(null, now)).toBe("never");
  });
});

describe("scale", () => {
  it("maps linearly and inverts ranges", () => {
    const s = linear([0, 10], [100, 0]);
    expect(s(0)).toBe(100);
    expect(s(5)).toBe(50);
  });

  it("produces nice ticks and domains", () => {
    expect(ticks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(ticks(-6, 8, 5)).toEqual([-6, -4, -2, 0, 2, 4, 6, 8]);
    expect(niceDomain(3.2, 47.9)).toEqual([0, 50]);
  });

  it("finds extents and nearest indices", () => {
    expect(extent([3, null, -1, 7, Number.NaN])).toEqual([-1, 7]);
    expect(extent([])).toBeNull();
    expect(nearestIndex([0, 10, 20, 30], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20, 30], 16)).toBe(2);
    expect(nearestIndex([0, 10, 20, 30], 99)).toBe(3);
  });
});

describe("filters", () => {
  it("round-trips library filters through the URL", () => {
    const q = parseLibraryQuery(new URLSearchParams("q=dune&sort=brightness&order=desc&max_brightness=35&min_warmth=-2&view=table"));
    expect(q.view).toBe("table");
    expect(q.ranges).toEqual([
      { metric: "brightness", min: null, max: 35 },
      { metric: "warmth", min: -2, max: null },
    ]);
    expect(filmsApiQuery(q)).toBe("q=dune&sort=brightness&order=desc&max_brightness=35&min_warmth=-2");
  });

  it("parses id lists defensively", () => {
    expect(parseIds("3,1,x,3,-2,4.5,7")).toEqual([3, 1, 7]);
    expect(parseIds(null)).toEqual([]);
  });
});

describe("color", () => {
  it("picks readable ink and stable category slots", () => {
    expect(inkOn("#f2d6a2")).toBe("#0b0b0b");
    expect(inkOn("#1f3347")).toBe("#ffffff");
    const slots = assignSlots(["B", "A", "B", null, "C", "D", "D", "B"], 2);
    expect([...slots.entries()]).toEqual([
      ["B", 0],
      ["D", 1],
    ]);
  });
});
