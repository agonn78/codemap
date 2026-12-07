export const DEFAULT_ZOOM_SPEED = 1;
export const MIN_ZOOM_SPEED = 0.25;
export const MAX_ZOOM_SPEED = 4;

const WHEEL_ZOOM_SENSITIVITY = 0.0014;
/** Chrome reports a macOS trackpad pinch as ctrl+wheel with very small deltas. */
const PINCH_WHEEL_GAIN = 5;

/** Keeps a persisted or user-provided speed inside the supported range. */
export function sanitizeZoomSpeed(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_ZOOM_SPEED;
  return Math.min(MAX_ZOOM_SPEED, Math.max(MIN_ZOOM_SPEED, value));
}

/** Wheel zoom factor for a screen-space delta, scaled by the speed setting. */
export function wheelZoomFactor(delta: number, speed: number, ctrlKey = false): number {
  if (!Number.isFinite(delta)) return 1;
  const gain = ctrlKey ? PINCH_WHEEL_GAIN : 1;
  return Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY * gain * sanitizeZoomSpeed(speed));
}

/** Pinch zoom factor for a distance ratio, scaled by the speed setting. */
export function pinchZoomFactor(ratio: number, speed: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 1;
  return Math.pow(ratio, sanitizeZoomSpeed(speed));
}