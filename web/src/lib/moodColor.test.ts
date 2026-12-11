import { describe, expect, it } from "vitest";
import { characteristicHex, hexLC } from "./moodColor";

describe("characteristicHex", () => {
  it("skips the dominant charcoal for the amber that gives the mood its character", () => {
    const palette = [
      { hex: "#1e1e12", share: 0.45 },
      { hex: "#030703", share: 0.2 },
      { hex: "#a8772f", share: 0.2 },
      { hex: "#6d6d6d", share: 0.15 },
    ];
    expect(characteristicHex(palette)).toBe("#a8772f");
  });

  it("gives an all-grey mood its middle grey", () => {
    const palette = [
      { hex: "#111111", share: 0.5 },
      { hex: "#777777", share: 0.3 },
      { hex: "#eeeeee", share: 0.2 },
    ];
    expect(characteristicHex(palette)).toBe("#777777");
  });

  it("measures OKLab lightness and chroma", () => {
    expect(hexLC("#ffffff").L).toBeCloseTo(1, 3);
    expect(hexLC("#808080").C).toBeLessThan(1e-3);
    expect(hexLC("#ff0000").C).toBeGreaterThan(0.2);
  });
});
