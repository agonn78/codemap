import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEATURES,
  FEATURE_DEFINITIONS,
  MINIMAL_FEATURES,
  enabledFeatureCount,
  featurePresetFlags,
  isFullPreset,
  isMinimalPreset,
  sanitizeFeatureFlags,
} from "./features";

describe("feature flags", () => {
  it("enables every capability by default", () => {
    expect(enabledFeatureCount(DEFAULT_FEATURES)).toBe(FEATURE_DEFINITIONS.length);
    expect(isFullPreset(DEFAULT_FEATURES)).toBe(true);
  });

  it("keeps a calm minimal preset with map, search, navigation and recent", () => {
    expect(MINIMAL_FEATURES.git).toBe(false);
    expect(MINIMAL_FEATURES.multiWindow).toBe(false);
    expect(MINIMAL_FEATURES.search).toBe(true);
    expect(MINIMAL_FEATURES.navigation).toBe(true);
    expect(MINIMAL_FEATURES.recent).toBe(true);
    expect(isMinimalPreset(featurePresetFlags("minimal"))).toBe(true);
  });

  it("sanitizes partial and malformed stored values", () => {
    const parsed = sanitizeFeatureFlags({
      git: false,
      minimap: "nope",
      unknown: true,
    });
    expect(parsed.git).toBe(false);
    expect(parsed.minimap).toBe(true);
    expect(parsed.metadata).toBe(true);
  });

  it("falls back to the full interface for junk", () => {
    expect(sanitizeFeatureFlags(null)).toEqual(DEFAULT_FEATURES);
    expect(sanitizeFeatureFlags("minimal")).toEqual(DEFAULT_FEATURES);
    expect(sanitizeFeatureFlags([])).toEqual(DEFAULT_FEATURES);
  });

  it("round-trips every known key", () => {
    const parsed = sanitizeFeatureFlags(MINIMAL_FEATURES);
    expect(parsed).toEqual(MINIMAL_FEATURES);
    expect(isMinimalPreset(parsed)).toBe(true);
  });
});
