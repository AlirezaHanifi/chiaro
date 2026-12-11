import { describe, expect, it } from "vitest";
import { medianSeries, sampleAt, smoothSeries } from "./smooth";

describe("smoothSeries", () => {
  it("averages a centered window", () => {
    const v = Array.from({ length: 100 }, (_, i) => (i % 2 ? 10 : 0));
    const s = smoothSeries(v, 0.03);
    // Window of 3 around an even index (value 0) holds 10, 0, 10; the raw swing of 10 shrinks to ~3.3.
    expect(s[50]).toBeCloseTo(20 / 3, 5);
    expect(s[51]).toBeCloseTo(10 / 3, 5);
  });
  it("keeps gaps and skips them inside windows", () => {
    const v: (number | null)[] = [1, 1, null, 3, 3, 3, 3, 3, 3, 3];
    const s = smoothSeries(v, 0.3);
    expect(s[2]).toBeNull();
    expect(s[3]).toBe(3); // neighbor null is ignored, not counted as 0
  });
  it("leaves a constant series unchanged and tiny series alone", () => {
    expect(smoothSeries(Array(50).fill(4)).every((x) => x === 4)).toBe(true);
    expect(smoothSeries([1, 2])).toEqual([1, 2]);
  });
});

describe("sampleAt and medianSeries", () => {
  it("samples by share of runtime", () => {
    expect(sampleAt([1, 2, 3, 4], 0)).toBe(1);
    expect(sampleAt([1, 2, 3, 4], 0.99)).toBe(4);
    expect(sampleAt([], 0.5)).toBeNull();
  });
  it("takes the median across films of different lengths, ignoring nulls", () => {
    const m = medianSeries([Array(10).fill(1), Array(20).fill(5), Array(40).fill(9), Array(5).fill(null)], 4);
    expect(m).toEqual([5, 5, 5, 5]);
    expect(medianSeries([[null, null]], 2)).toEqual([null, null]);
  });
});
