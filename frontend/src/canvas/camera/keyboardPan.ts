import { sanitizePanSpeed } from "./panSpeed";

export const PAN_STEP_PIXELS = 90;
export const FAST_PAN_MULTIPLIER = 3;

interface Direction {
  readonly x: number;
  readonly y: number;
}

/**
 * Screen-space pan directions. Positive x moves the content right (camera
 * left), mirroring Camera.panByScreen. WASD uses physical key positions, so
 * AZERTY users naturally get ZQSD.
 */
const DIRECTIONS: Readonly<Record<string, Direction>> = {
  ArrowLeft: { x: 1, y: 0 },
  ArrowRight: { x: -1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
  KeyA: { x: 1, y: 0 },
  KeyD: { x: -1, y: 0 },
  KeyW: { x: 0, y: 1 },
  KeyS: { x: 0, y: -1 },
};

/** Returns the pan delta for a keyboard event code, or null if it is not a movement key. */
export function panStepForKey(
  code: string,
  shiftKey: boolean,
  speed: number,
): { x: number; y: number } | null {
  const direction = DIRECTIONS[code];
  if (!direction) return null;
  const step =
    PAN_STEP_PIXELS * sanitizePanSpeed(speed) * (shiftKey ? FAST_PAN_MULTIPLIER : 1);
  return { x: direction.x * step, y: direction.y * step };
}
