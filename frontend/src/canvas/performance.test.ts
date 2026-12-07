import { describe, expect, it } from "vitest";
import { generateDemoDataset } from "../features/demo/generateDemoDataset";
import { FileSpatialIndex } from "./layout/SpatialIndex";
import { TreemapLayoutStrategy } from "./layout/TreemapLayoutStrategy";
import type { FileBox } from "../types/layout";

describe("10 000-file performance baseline", () => {
  it("measures generation, placement, indexing and culling", () => {
    const generatedStart = performance.now();
    const dataset = generateDemoDataset({ files: 10_000, seed: 20_260_117 });
    const generationMs = performance.now() - generatedStart;

    const layoutStart = performance.now();
    const layout = new TreemapLayoutStrategy().compute(dataset);
    const layoutMs = performance.now() - layoutStart;

    const indexStart = performance.now();
    const index = new FileSpatialIndex(layout.files, layout.bounds);
    const indexMs = performance.now() - indexStart;

    const visible: FileBox[] = [];
    const viewport = {
      x: layout.bounds.x + layout.bounds.width * 0.4,
      y: layout.bounds.y + layout.bounds.height * 0.4,
      width: layout.bounds.width * 0.15,
      height: layout.bounds.height * 0.15,
    };
    const queryStart = performance.now();
    for (let iteration = 0; iteration < 1_000; iteration += 1) index.query(viewport, visible);
    const queryMs = performance.now() - queryStart;

    const fileArea = layout.files.reduce((sum, file) => sum + file.width * file.height, 0);
    const tiny = layout.files.filter((file) => file.width < 20 || file.height < 20).length;

    console.info(
      [
        "CodeMap 10k baseline",
        "generation=" + generationMs.toFixed(1) + "ms",
        "layout=" + layoutMs.toFixed(1) + "ms",
        "index=" + indexMs.toFixed(1) + "ms",
        "1000_queries=" + queryMs.toFixed(1) + "ms",
        "visible=" + visible.length,
        "world=" + Math.round(layout.bounds.width) + "x" + Math.round(layout.bounds.height),
        "avg_tile=" + Math.round(fileArea / layout.files.length) + "u2",
        "tiny_tiles=" + tiny,
      ].join(" | "),
    );

    expect(dataset.stats.files).toBe(10_000);
    expect(layout.files).toHaveLength(10_000);
    expect(layoutMs).toBeLessThan(5_000);
    expect(indexMs).toBeLessThan(2_000);
    expect(queryMs).toBeLessThan(2_000);
  }, 20_000);
});
