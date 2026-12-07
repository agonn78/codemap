import { describe, expect, it } from "vitest";
import {
  FAST_PAN_MULTIPLIER,
  PAN_STEP_PIXELS,
  panStepForKey,
} from "./keyboardPan";

describe("keyboard pan", () => {
  it("maps arrow keys to screen-space directions", () => {
    expect(panStepForKey("ArrowLeft", false, 1)).toEqual({ x: PAN_STEP_PIXELS, y: 0 });
    expect(panStepForKey("ArrowRight", false, 1)).toEqual({ x: -PAN_STEP_PIXELS, y: 0 });
    expect(panStepForKey("ArrowUp", false, 1)).toEqual({ x: 0, y: PAN_STEP_PIXELS });
    expect(panStepForKey("ArrowDown", false, 1)).toEqual({ x: 0, y: -PAN_STEP_PIXELS });
  });

  it("supports physical WASD positions", () => {
    expect(panStepForKey("KeyA", false, 1)).toEqual({ x: PAN_STEP_PIXELS, y: 0 });
    expect(panStepForKey("KeyD", false, 1)).toEqual({ x: -PAN_STEP_PIXELS, y: 0 });
    expect(panStepForKey("KeyW", false, 1)).toEqual({ x: 0, y: PAN_STEP_PIXELS });
    expect(panStepForKey("KeyS", false, 1)).toEqual({ x: 0, y: -PAN_STEP_PIXELS });
  });

  it("scales with pan speed and shift", () => {
    expect(panStepForKey("ArrowLeft", false, 2)).toEqual({ x: PAN_STEP_PIXELS * 2, y: 0 });
    expect(panStepForKey("ArrowLeft", true, 1)).toEqual({
      x: PAN_STEP_PIXELS * FAST_PAN_MULTIPLIER,
      y: 0,
    });
  });

  it("ignores unrelated keys", () => {
    expect(panStepForKey("KeyQ", false, 1)).toBeNull();
    expect(panStepForKey("", false, 1)).toBeNull();
  });
});
