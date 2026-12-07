import { describe, expect, it } from "vitest";
import { sanitizeFavoriteIds } from "./favorites";

describe("favorites", () => {
  it("deduplicates and bounds favorites", () => {
    expect(sanitizeFavoriteIds(["a", "a", "b", null])).toEqual(["a", "b"]);
    expect(sanitizeFavoriteIds(Array.from({ length: 60 }, (_, i) => "f" + i))).toHaveLength(50);
  });
});
