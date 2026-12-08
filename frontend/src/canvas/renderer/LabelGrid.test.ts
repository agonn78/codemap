import { describe, expect, it } from "vitest";
import { LabelGrid } from "./LabelGrid";

describe("LabelGrid", () => {
  it("accepts disjoint labels and rejects overlapping ones", () => {
    const grid = new LabelGrid(32);
    expect(grid.claim({ x: 0, y: 0, width: 10, height: 10 })).toBe(true);
    expect(grid.claim({ x: 20, y: 0, width: 10, height: 10 })).toBe(true);
    expect(grid.claim({ x: 11, y: 0, width: 10, height: 10 })).toBe(false);
  });

  it("detects collisions across cell boundaries", () => {
    const grid = new LabelGrid(16);
    expect(grid.claim({ x: 14, y: 14, width: 8, height: 8 })).toBe(true);
    expect(grid.claim({ x: 20, y: 20, width: 8, height: 8 })).toBe(false);
  });

  it("resets between frames", () => {
    const grid = new LabelGrid();
    expect(grid.claim({ x: 0, y: 0, width: 10, height: 10 })).toBe(true);
    grid.reset();
    expect(grid.claim({ x: 0, y: 0, width: 10, height: 10 })).toBe(true);
  });
});
