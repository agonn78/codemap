import { describe, expect, it } from "vitest";
import { sanitizeReadingScrim, sanitizeReadingSize } from "./readingPreferences";

describe("reading preferences", () => {
  it("accepts a valid stored size", () => {
    expect(sanitizeReadingSize(640, 480)).toEqual({ width: 640, height: 480 });
  });

  it("rejects invalid or too small sizes", () => {
    expect(sanitizeReadingSize(undefined, 480)).toBeNull();
    expect(sanitizeReadingSize(100, 100)).toBeNull();
    expect(sanitizeReadingSize(Number.NaN, 480)).toBeNull();
  });

  it("clamps the scrim opacity", () => {
    expect(sanitizeReadingScrim(-1)).toBe(0);
    expect(sanitizeReadingScrim(2)).toBe(0.8);
    expect(sanitizeReadingScrim("x")).toBe(0.46);
  });
});
