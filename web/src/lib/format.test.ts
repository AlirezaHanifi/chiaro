import { describe, expect, it } from "vitest";
import { cardHeading, episodeLabel, episodeOf, seasonOf, shortCode } from "./format";

describe("episode helpers", () => {
  it("reads the season and short code from a title", () => {
    expect(seasonOf("Severance S02E05")).toBe(2);
    expect(seasonOf("Severance S10E01")).toBe(10);
    expect(shortCode("Severance S02E05")).toBe("E05");
    expect(episodeOf("Severance S02E05")?.show).toBe("Severance");
  });
  it("returns null for films", () => {
    expect(seasonOf("Heat")).toBeNull();
    expect(shortCode("Heat")).toBeNull();
    expect(episodeLabel({ title: "Heat" })).toBeNull();
  });
  it("labels an episode with its name when known, truncated when long", () => {
    expect(episodeLabel({ title: "Severance S01E02", episode_title: "Half Loop" })).toBe("E02 · Half Loop");
    expect(episodeLabel({ title: "Severance S01E02", episode_title: null })).toBe("E02");
    expect(episodeLabel({ title: "Severance S01E02", episode_title: "A very long episode name indeed" }, 10)).toBe("E02 · A very lo…");
  });
});

describe("cardHeading", () => {
  it("titles an episode with the show and subtitles it with code, name, year and director", () => {
    const h = cardHeading({ title: "Severance S02E03", episode_title: "Who Is Alive?", year: 2025, directors: ["Ben Stiller"] });
    expect(h).toEqual({ title: "Severance", sub: "S02E03  ·  Who Is Alive?  ·  2025  ·  dir. Ben Stiller" });
    expect(cardHeading({ title: "Heat", year: 1995, directors: ["Michael Mann"] })).toEqual({ title: "Heat", sub: "1995  ·  dir. Michael Mann" });
  });
});
