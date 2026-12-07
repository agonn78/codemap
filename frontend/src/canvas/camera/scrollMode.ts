import { IS_MAC } from "../../utils/platform";

export type ScrollMode = "pan" | "zoom";

/**
 * macOS trackpads are expected to pan with two fingers and zoom with a pinch.
 * Other platforms keep the historical wheel-to-zoom behavior.
 */
export const DEFAULT_SCROLL_MODE: ScrollMode = IS_MAC ? "pan" : "zoom";

export function sanitizeScrollMode(value: unknown): ScrollMode {
  return value === "pan" || value === "zoom" ? value : DEFAULT_SCROLL_MODE;
}
