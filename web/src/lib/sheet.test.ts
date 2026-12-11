import { describe, expect, it } from "vitest";
import { sheetColumns, sheetLayout } from "./sheet";

describe("sheet layout", () => {
  it("chooses columns by card shape and count", () => {
    expect([1, 2, 3, 4, 6].map((n) => sheetColumns(n, false))).toEqual([1, 2, 3, 2, 3]);
    expect([1, 2, 3, 5].map((n) => sheetColumns(n, true))).toEqual([1, 1, 2, 2]);
  });

  it("places cards on a grid with a gap around each", () => {
    const l = sheetLayout(4, 1080, 1350, false, 48);
    expect(l.cols).toBe(2);
    expect(l.rows).toBe(2);
    expect(l.scale).toBe(1);
    expect(l.width).toBe(48 + 2 * (1080 + 48));
    expect(l.height).toBe(48 + 2 * (1350 + 48));
    expect(l.cells[3]).toEqual({ x: 48 + 1080 + 48, y: 48 + 1350 + 48 });
  });

  it("scales a big sheet down to the size limit", () => {
    const l = sheetLayout(25, 1080, 1920, false, 48, 8192);
    expect(Math.max(l.width, l.height)).toBeLessThanOrEqual(8192);
    expect(l.scale).toBeLessThan(1);
    const last = l.cells[24]!;
    expect(last.x + l.cardW).toBeLessThanOrEqual(l.width);
    expect(last.y + l.cardH).toBeLessThanOrEqual(l.height);
  });
});
