import { describe, expect, it } from "vitest";
import type { Rect } from "../../types";
import { squarify } from "./squarify";

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - 0.001 &&
    a.x + a.width > b.x + 0.001 &&
    a.y < b.y + b.height - 0.001 &&
    a.y + a.height > b.y + 0.001
  );
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4_294_967_296;
  };
}

describe("squarify", () => {
  it("fills arbitrary rectangles with non-overlapping cells", () => {
    const random = createRandom(1);
    for (let iteration = 0; iteration < 200; iteration += 1) {
      const count = 2 + Math.floor(random() * 40);
      const items = Array.from({ length: count }, (_, index) => ({
        key: "item-" + index,
        value: 1 + random() * 100_000,
        data: index,
      }));
      const rect = {
        x: 0,
        y: 0,
        width: 100 + random() * 5000,
        height: 100 + random() * 5000,
      };
      const placed = squarify(rect, items);
      expect(placed).toHaveLength(count);

      const area = placed.reduce((sum, item) => sum + item.rect.width * item.rect.height, 0);
      expect(area / (rect.width * rect.height)).toBeGreaterThan(0.999);
      expect(area / (rect.width * rect.height)).toBeLessThan(1.001);

      for (let index = 0; index < placed.length; index += 1) {
        for (let other = index + 1; other < placed.length; other += 1) {
          const a = placed[index];
          const b = placed[other];
          if (!a || !b) continue;
          expect(intersects(a.rect, b.rect)).toBe(false);
        }
      }
    }
  });

  it("keeps a single item full-size", () => {
    const rect = { x: 4, y: 8, width: 300, height: 200 };
    const placed = squarify(rect, [{ key: "only", value: 12, data: "only" }]);
    expect(placed).toHaveLength(1);
    expect(placed[0]?.rect).toEqual(rect);
  });
});
