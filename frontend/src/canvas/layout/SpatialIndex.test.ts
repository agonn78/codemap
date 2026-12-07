import { describe, expect, it } from "vitest";
import type { FileBox } from "../../types/layout";
import { generateDemoDataset } from "../../features/demo/generateDemoDataset";
import { FileSpatialIndex, rectsIntersect } from "./SpatialIndex";
import { TreemapLayoutStrategy } from "./TreemapLayoutStrategy";

function makeBox(id: string, x: number, y: number, width = 20, height = 20): FileBox {
  return { id, kind: "file", x, y, width, height };
}

describe("FileSpatialIndex", () => {
  it("returns intersecting boxes without duplicates", () => {
    const boxes = [
      makeBox("a", 0, 0),
      makeBox("b", 100, 0),
      makeBox("c", 0, 100),
      makeBox("d", 500, 500),
      makeBox("e", 510, 505),
    ];
    const index = new FileSpatialIndex(boxes, { x: 0, y: 0, width: 600, height: 600 }, 64);
    const out: FileBox[] = [];

    index.query({ x: 90, y: -5, width: 40, height: 40 }, out);
    expect(out.map((box) => box.id).sort()).toEqual(["b"]);

    index.query({ x: 0, y: 0, width: 130, height: 130 }, out);
    expect(out.map((box) => box.id).sort()).toEqual(["a", "b", "c"]);

    index.query({ x: 0, y: 0, width: 1000, height: 1000 }, out);
    expect(out).toHaveLength(5);
    expect(new Set(out.map((box) => box.id)).size).toBe(5);
  });

  it("finds files under a point across cell boundaries", () => {
    const boxes = [makeBox("a", 63, 63, 10, 10), makeBox("b", 200, 200)];
    const index = new FileSpatialIndex(boxes, { x: 0, y: 0, width: 400, height: 400 }, 64);
    const out: FileBox[] = [];

    index.query({ x: 65, y: 65, width: 0.1, height: 0.1 }, out);
    expect(out.map((box) => box.id)).toContain("a");
    expect(rectsIntersect(out[0] ?? makeBox("none", 0, 0), { x: 65, y: 65, width: 0.1, height: 0.1 })).toBe(true);
  });

  it("prunes a 10 000-file map to a small visible set", () => {
    const dataset = generateDemoDataset({ files: 10_000, seed: 2026 });
    const layout = new TreemapLayoutStrategy().compute(dataset);
    const index = new FileSpatialIndex(layout.files, layout.bounds);
    const out: FileBox[] = [];
    const viewport = {
      x: layout.bounds.x + layout.bounds.width * 0.45,
      y: layout.bounds.y + layout.bounds.height * 0.45,
      width: layout.bounds.width * 0.1,
      height: layout.bounds.height * 0.1,
    };

    const started = performance.now();
    for (let iteration = 0; iteration < 500; iteration += 1) index.query(viewport, out);
    const elapsed = performance.now() - started;

    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThan(1_500);
    expect(new Set(out.map((box) => box.id)).size).toBe(out.length);
    expect(elapsed).toBeLessThan(1_500);
  });
});
