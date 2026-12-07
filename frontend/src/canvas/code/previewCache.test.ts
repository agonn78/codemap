import { describe, expect, it } from "vitest";
import { PreviewCache, type PreviewEntry } from "./previewCache";

function entry(content: string): PreviewEntry {
  return {
    content,
    language: "TypeScript",
    binary: false,
    truncated: false,
    error: null,
    fetchedAt: 1,
    lineCount: 1,
  };
}

describe("PreviewCache", () => {
  it("evicts the least recently used entry", () => {
    const cache = new PreviewCache(2);
    cache.set("a", entry("a"));
    cache.set("b", entry("b"));
    expect(cache.get("a")?.content).toBe("a");
    cache.set("c", entry("c"));
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")?.content).toBe("a");
    expect(cache.size).toBe(2);
  });

  it("evicts when the byte budget is exceeded and accounts deletions", () => {
    const cache = new PreviewCache(10, 200);
    cache.set("a", entry("x".repeat(120)));
    cache.set("b", entry("y".repeat(120)));
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")?.content.length).toBe(120);
    cache.delete("b");
    expect(cache.byteSize).toBe(0);
    expect(cache.size).toBe(0);
  });

  it("refreshes recency on get and replaces entries", () => {
    const cache = new PreviewCache(2);
    cache.set("a", entry("a"));
    cache.set("b", entry("b"));
    cache.set("a", entry("a2"));
    expect(cache.get("a")?.content).toBe("a2");
    cache.set("c", entry("c"));
    expect(cache.get("b")).toBeUndefined();
  });
});