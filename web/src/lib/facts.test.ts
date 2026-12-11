import { describe, expect, it } from "vitest";
import { filmFacts } from "./facts";

const film = (id: number, brightness: number, extra: Record<string, number> = {}) => ({
  id,
  title: `F${id}`,
  metrics: { brightness, ...extra },
  palette: [{ hex: "#101010", share: 0.4, name: "black" }],
  duration: 6000,
});

describe("film facts", () => {
  it("ranks a film against the owner's library", () => {
    const lib = [film(1, 10), film(2, 40), film(3, 60), film(4, 30)];
    const facts = filmFacts(lib[0]!, lib);
    expect(facts[0]).toMatchObject({ big: "#1", label: "darkest of your 4 titles" });
  });

  it("counts shots from the cut rate and names the top color", () => {
    const f = filmFacts(film(1, 30, { cut_rate: 4, shot_length: 6.5, shadows: 62 }));
    const labels = f.map((x) => `${x.big} ${x.label}`);
    expect(labels).toContain("≈400 shots, a cut every 6.5 s");
    expect(labels).toContain("62% of the picture sits in shadow");
    expect(labels).toContain("40% of the screen is black");
  });

  it("says nothing comparative about a tiny library", () => {
    expect(filmFacts(film(1, 10), [film(1, 10), film(2, 20)]).some((x) => x.big === "#1")).toBe(false);
  });
});
