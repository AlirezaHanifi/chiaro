import { describe, expect, it } from "vitest";
import type { FilmCard, MetricDef } from "../api";
import { libraryCounts, pickSuperlatives } from "./libraryStats";

const def = (key: string, unit = "", extra: Partial<MetricDef> = {}): MetricDef => ({
  key, name: key, short: "", definition: "", unit, direction: "", range: [0, 100], scale: 1, tier: "survey", signed: false, similarity: true, ...extra,
});
const film = (title: string, metrics: Record<string, number>, duration = 3600): FilmCard =>
  ({ id: 1, title, year: 2000, metrics, palette: [], duration }) as unknown as FilmCard;

const defs = { brightness: def("brightness", "L×100"), colorfulness: def("colorfulness", "C×100"), cut_rate: def("cut_rate", "cuts/min") };

describe("library stats", () => {
  it("counts a series once and sums hours", () => {
    const c = libraryCounts([film("Alien", {}, 7200), film("Show S01E01", {}, 1800), film("Show S01E02", {}, 1800), film("Heat", {}, 3600)]);
    expect(c).toMatchObject({ films: 2, shows: 1, episodes: 2 });
    expect(c.hours).toBeCloseTo(4);
  });

  it("picks records across films, skipping missing measures and episodes", () => {
    const films = [
      film("A", { brightness: 20, colorfulness: 5 }),
      film("B", { brightness: 60, colorfulness: 9 }),
      film("C", { brightness: 40, colorfulness: 7 }),
      film("Show S01E01", { brightness: 1, colorfulness: 99 }),
    ];
    const s = pickSuperlatives(films, defs);
    expect(s.map((x) => x.label)).toEqual(["Darkest", "Brightest", "Most colorful"]); // no cut_rate anywhere
    expect(s[0]).toMatchObject({ title: "A", value: "20.0 L×100" });
    expect(s[1]?.title).toBe("B");
    expect(s[2]?.title).toBe("B");
  });

  it("needs a few films before it names a record, and caps the list", () => {
    expect(pickSuperlatives([film("A", { brightness: 1 }), film("B", { brightness: 2 })], defs)).toEqual([]);
    const many = ["a", "b", "c"].map((t, i) => film(t, { brightness: i, colorfulness: i, cut_rate: i, warmth: i }));
    const all = { ...defs, warmth: def("warmth", "", { signed: true }) };
    expect(pickSuperlatives(many, all, 4)).toHaveLength(4);
  });
});
