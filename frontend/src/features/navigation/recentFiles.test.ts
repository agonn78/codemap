import { describe, expect, it } from "vitest";
import { sanitizeRecentIds } from "./recentFiles";

describe("recent files", () => {
  it("deduplicates and bounds the list", () => {
    expect(sanitizeRecentIds(["a", "b", "a", 3, null, ""])).toEqual(["a", "b"]);
    const many = Array.from({ length: 20 }, (_, index) => "f" + index);
    expect(sanitizeRecentIds(many)).toHaveLength(12);
  });

  it("ignores invalid values", () => {
    expect(sanitizeRecentIds(null)).toEqual([]);
    expect(sanitizeRecentIds("abc")).toEqual([]);
  });
});
