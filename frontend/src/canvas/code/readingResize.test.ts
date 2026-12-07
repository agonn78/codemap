import { describe, expect, it } from "vitest";
import { clampReadingRect, resizeReadingRect, snapReadingRect } from "./readingResize";

const start = { x: 100, y: 80, width: 400, height: 300 };
const bounds = { width: 1000, height: 800 };

describe("reading resize", () => {
  it("grows from the south-east corner", () => {
    expect(resizeReadingRect(start, 50, 40, "se", bounds)).toEqual({
      x: 100,
      y: 80,
      width: 450,
      height: 340,
    });
  });

  it("resizes from the north-west corner", () => {
    expect(resizeReadingRect(start, -30, -20, "nw", bounds)).toEqual({
      x: 70,
      y: 60,
      width: 430,
      height: 320,
    });
  });

  it("enforces minimum dimensions", () => {
    const rect = resizeReadingRect(start, -1000, -1000, "se", bounds);
    expect(rect.width).toBe(280);
    expect(rect.height).toBe(200);
  });

  it("clamps to the container", () => {
    const rect = resizeReadingRect(start, 2000, 2000, "se", bounds);
    expect(rect).toEqual({ x: 100, y: 80, width: 900, height: 720 });
  });

  it("snaps close to the container edges", () => {
    expect(snapReadingRect({ x: 8, y: 792, width: 400, height: 300 }, bounds)).toEqual({
      x: 0,
      y: 500,
      width: 400,
      height: 300,
    });
  });

  it("keeps a resized card inside the visible area", () => {
    expect(clampReadingRect({ x: -50, y: 700, width: 600, height: 400 }, bounds)).toEqual({
      x: 0,
      y: 400,
      width: 600,
      height: 400,
    });
  });
});