import { describe, expect, it } from "vitest";
import { sanitizeNote } from "./notes";

describe("notes", () => {
  it("bounds note length", () => {
    expect(sanitizeNote("x".repeat(5_000))).toHaveLength(4_000);
    expect(sanitizeNote(42)).toBe("");
  });
});
