import { describe, expect, it } from "vitest";
import {
  DEFAULT_ZOOM_SPEED,
  MAX_ZOOM_SPEED,
  MIN_ZOOM_SPEED,
  pinchZoomFactor,
  sanitizeZoomSpeed,
  wheelZoomFactor,
} from "./zoomSpeed";

describe("zoom speed", () => {
  it("falls back to the default for invalid values", () => {
    expect(sanitizeZoomSpeed(undefined)).toBe(DEFAULT_ZOOM_SPEED);
    expect(sanitizeZoomSpeed("fast")).toBe(DEFAULT_ZOOM_SPEED);
    expect(sanitizeZoomSpeed(Number.NaN)).toBe(DEFAULT_ZOOM_SPEED);
  });

  it("clamps persisted values to the slider range", () => {
    expect(sanitizeZoomSpeed(0.01)).toBe(MIN_ZOOM_SPEED);
    expect(sanitizeZoomSpeed(20)).toBe(MAX_ZOOM_SPEED);
    expect(sanitizeZoomSpeed(2)).toBe(2);
  });

  it("scales wheel zoom exponentially with the speed", () => {
    const slow = wheelZoomFactor(100, 0.5);
    const normal = wheelZoomFactor(100, 1);
    const fast = wheelZoomFactor(100, 2);
    expect(slow).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(fast);
    expect(fast).toBeCloseTo(normal * normal, 12);
    expect(wheelZoomFactor(Number.NaN, 1)).toBe(1);
  });

  it("boosts ctrl+wheel pinch gestures from the trackpad", () => {
    const wheel = wheelZoomFactor(100, 1);
    const pinch = wheelZoomFactor(100, 1, true);
    expect(pinch).toBeLessThan(wheel);
    expect(pinch).toBeCloseTo(Math.pow(wheel, 5), 12);
    expect(wheelZoomFactor(100, 2, true)).toBeCloseTo(Math.pow(wheelZoomFactor(100, 2), 5), 12);
  });

  it("scales pinch zoom through the distance ratio", () => {
    expect(pinchZoomFactor(2, 1)).toBeCloseTo(2, 12);
    expect(pinchZoomFactor(2, 2)).toBeCloseTo(4, 12);
    expect(pinchZoomFactor(2, 0.5)).toBeCloseTo(Math.SQRT2, 12);
    expect(pinchZoomFactor(0, 1)).toBe(1);
  });
});