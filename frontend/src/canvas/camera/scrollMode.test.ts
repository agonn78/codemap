import { describe, expect, it } from "vitest";
import { DEFAULT_SCROLL_MODE, sanitizeScrollMode } from "./scrollMode";

describe("scroll mode", () => {
  it("accepts known modes", () => {
    expect(sanitizeScrollMode("pan")).toBe("pan");
    expect(sanitizeScrollMode("zoom")).toBe("zoom");
  });

  it("falls back to the platform default", () => {
    expect(sanitizeScrollMode(undefined)).toBe(DEFAULT_SCROLL_MODE);
    expect(sanitizeScrollMode("other")).toBe(DEFAULT_SCROLL_MODE);
  });
});
