export const DEFAULT_PAN_SPEED = 1;
export const MIN_PAN_SPEED = 0.25;
export const MAX_PAN_SPEED = 4;

/** Keeps a persisted or user-provided pan speed inside the supported range. */
export function sanitizePanSpeed(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_PAN_SPEED;
  return Math.min(MAX_PAN_SPEED, Math.max(MIN_PAN_SPEED, value));
}

/** Scales a screen-space drag delta by the pan speed setting. */
export function panDelta(dx: number, dy: number, speed: number): { x: number; y: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { x: 0, y: 0 };
  const gain = sanitizePanSpeed(speed);
  return { x: dx * gain, y: dy * gain };
}
