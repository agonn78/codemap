import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAN_SPEED,
  MAX_PAN_SPEED,
  MIN_PAN_SPEED,
  panDelta,
  sanitizePanSpeed,
} from "./panSpeed";

describe("pan speed", () => {
  it("falls back to the default for invalid values", () => {
    expect(sanitizePanSpeed(undefined)).toBe(DEFAULT_PAN_SPEED);
    expect(sanitizePanSpeed("slow")).toBe(DEFAULT_PAN_SPEED);
    expect(sanitizePanSpeed(Number.NaN)).toBe(DEFAULT_PAN_SPEED);
  });

  it("clamps persisted values to the slider range", () => {
    expect(sanitizePanSpeed(0.01)).toBe(MIN_PAN_SPEED);
    expect(sanitizePanSpeed(20)).toBe(MAX_PAN_SPEED);
    expect(sanitizePanSpeed(2)).toBe(2);
  });

  it("scales drag deltas linearly", () => {
    expect(panDelta(100, -40, 1)).toEqual({ x: 100, y: -40 });
    expect(panDelta(100, -40, 2)).toEqual({ x: 200, y: -80 });
    expect(panDelta(100, -40, 0.5)).toEqual({ x: 50, y: -20 });
  });

  it("ignores non-finite drag deltas", () => {
    expect(panDelta(Number.NaN, 10, 1)).toEqual({ x: 0, y: 0 });
  });
});
