import { describe, expect, it } from "vitest";
import { generateDemoDataset } from "../features/demo/generateDemoDataset";
import { FileSpatialIndex } from "./layout/SpatialIndex";
import { IncrementalTreemapLayoutStrategy } from "./layout/IncrementalTreemapLayoutStrategy";
import type { FileBox } from "../types/layout";

const nodeProcess = (
  globalThis as typeof globalThis & {
    process?: { env: Record<string, string | undefined>; memoryUsage?: () => { heapUsed: number } };
  }
).process;
const RUN_STRESS = nodeProcess?.env.CODEMAP_STRESS === "1";

describe.skipIf(!RUN_STRESS)("stress layout 50k–500k", () => {
  it("generates, lays out and indexes all reference sizes", () => {
    for (const size of [10_000, 50_000, 100_000, 250_000, 500_000]) {
      const generatedAt = performance.now();
      const dataset = generateDemoDataset({ files: size, seed: 20_260_117 });
      const generationMs = performance.now() - generatedAt;

      const strategy = new IncrementalTreemapLayoutStrategy();
      const layoutAt = performance.now();
      const layout = strategy.compute(dataset);
      const layoutMs = performance.now() - layoutAt;

      const indexAt = performance.now();
      const index = new FileSpatialIndex(layout.files, layout.bounds);
      const indexMs = performance.now() - indexAt;

      const out: FileBox[] = [];
      const viewport = {
        x: layout.bounds.x + layout.bounds.width * 0.42,
        y: layout.bounds.y + layout.bounds.height * 0.42,
        width: layout.bounds.width * 0.08,
        height: layout.bounds.height * 0.08,
      };
      const queryAt = performance.now();
      for (let iteration = 0; iteration < 1_000; iteration += 1) index.query(viewport, out);
      const queryMs = performance.now() - queryAt;

      const leaf = dataset.folders.find(
        (folder) => folder.childFolderIds.length === 0 && folder.childFileIds.length > 0,
      );
      let incrementalMs = 0;
      if (leaf) {
        const newFileId = "f_stress_" + size;
        const newFile = {
          id: newFileId,
          type: "file" as const,
          name: "stress-added.ts",
          path: leaf.path + "/stress-added.ts",
          parentId: leaf.id,
          extension: ".ts",
          kind: "typescript" as const,
          language: "TypeScript",
          size: 1234,
        };
        const changedFolders = dataset.folders.map((folder) =>
          folder.id === leaf.id
            ? { ...folder, childFileIds: [...folder.childFileIds, newFileId] }
            : folder,
        );
        const changedFiles = [...dataset.files, newFile];
        const changedById = new Map([...changedFolders, ...changedFiles].map((node) => [node.id, node]));
        const changedDataset = {
          ...dataset,
          folders: changedFolders,
          files: changedFiles,
          byId: changedById,
          stats: { ...dataset.stats, files: dataset.stats.files + 1 },
        };
        const incAt = performance.now();
        const incremental = strategy.compute(changedDataset);
        incrementalMs = performance.now() - incAt;
        expect(incremental.mode).toBe("incremental");
        expect(incremental.boxes.has(newFileId)).toBe(true);
        const untouched = dataset.folders.find(
          (folder) => folder.id !== leaf.id && folder.id !== dataset.rootId,
        );
        if (untouched) {
          expect(incremental.boxes.get(untouched.id)?.x).toBe(layout.boxes.get(untouched.id)?.x);
          expect(incremental.boxes.get(untouched.id)?.y).toBe(layout.boxes.get(untouched.id)?.y);
        }
      }

      const heapMb = nodeProcess?.memoryUsage
        ? nodeProcess.memoryUsage().heapUsed / 1024 / 1024
        : 0;
      console.info(
        [
          "CodeMap stress",
          "files=" + size,
          "folders=" + dataset.stats.folders,
          "generation=" + generationMs.toFixed(1) + "ms",
          "layout=" + layoutMs.toFixed(1) + "ms",
          "index=" + indexMs.toFixed(1) + "ms",
          "1000_queries=" + queryMs.toFixed(1) + "ms",
          "incremental_add=" + incrementalMs.toFixed(1) + "ms",
          "visible=" + out.length,
          "world=" + Math.round(layout.bounds.width) + "x" + Math.round(layout.bounds.height),
          "heap=" + heapMb.toFixed(1) + "MB",
        ].join(" | "),
      );

      expect(dataset.files).toHaveLength(size);
      expect(layout.files).toHaveLength(size);
      expect(Number.isFinite(layout.bounds.width)).toBe(true);
      expect(Number.isFinite(layout.bounds.height)).toBe(true);
      expect(layoutMs).toBeLessThan(120_000);
      expect(indexMs).toBeLessThan(30_000);
    }
  }, 600_000);
});
