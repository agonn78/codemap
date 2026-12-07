import { describe, expect, it } from "vitest";
import type { FileKind } from "../../types";
import {
  DEFAULT_DEMO_SEED,
  generateDemoDataset,
} from "./generateDemoDataset";

const REQUIRED: readonly FileKind[] = [
  "typescript",
  "javascript",
  "go",
  "python",
  "php",
  "csharp",
  "json",
  "yaml",
  "markdown",
  "sql",
  "powershell",
];

describe("generateDemoDataset", () => {
  it("generates exactly 10 000 files, hundreds of folders and deep paths", () => {
    const dataset = generateDemoDataset({ files: 10_000, seed: DEFAULT_DEMO_SEED });

    expect(dataset.stats.files).toBe(10_000);
    expect(dataset.files).toHaveLength(10_000);
    expect(dataset.stats.folders).toBeGreaterThan(350);
    expect(dataset.folders.length).toBe(dataset.stats.folders);
    expect(dataset.stats.maxDepth).toBeGreaterThanOrEqual(5);
    expect(dataset.byId.size).toBe(10_000 + dataset.stats.folders);
    expect(dataset.stats.totalBytes).toBeGreaterThan(10_000_000);
  });

  it("covers every required language category", () => {
    const dataset = generateDemoDataset({ files: 10_000, seed: DEFAULT_DEMO_SEED });
    const kinds = new Set(dataset.files.map((file) => file.kind));
    for (const kind of REQUIRED) expect(kinds.has(kind)).toBe(true);
    expect(kinds.size).toBeGreaterThanOrEqual(11);
  });

  it("is fully deterministic for a given seed", () => {
    const first = generateDemoDataset({ files: 2_500, seed: 12_345 });
    const second = generateDemoDataset({ files: 2_500, seed: 12_345 });

    expect(second.files).toEqual(first.files);
    expect(second.folders).toEqual(first.folders);
    expect(second.stats).toEqual(first.stats);
    expect(second.rootId).toBe(first.rootId);
    expect(second.seed).toBe(12_345);
  });

  it("changes the map when the seed changes", () => {
    const first = generateDemoDataset({ files: 500, seed: 1 });
    const second = generateDemoDataset({ files: 500, seed: 2 });
    expect(second.files.map((file) => file.path).join("|")).not.toBe(
      first.files.map((file) => file.path).join("|"),
    );
  });

  it("gives every file a complete name and matching path", () => {
    const dataset = generateDemoDataset({ files: 2_000, seed: 31 });
    for (const file of dataset.files) {
      expect(file.name.toLowerCase().endsWith(file.extension.toLowerCase())).toBe(true);
      expect(file.path.endsWith("/" + file.name) || file.path === file.name).toBe(true);
      expect(file.name.includes(".")).toBe(true);
    }
  });

  it("keeps folder statistics consistent with the tree", () => {
    const dataset = generateDemoDataset({ files: 3_000, seed: 777 });
    const root = dataset.byId.get(dataset.rootId);
    expect(root?.type).toBe("folder");
    if (!root || root.type !== "folder") return;
    expect(root.stats.files).toBe(3_000);
    expect(root.stats.folders).toBe(dataset.stats.folders - 1);
    expect(root.stats.totalBytes).toBe(dataset.stats.totalBytes);

    const fileIds = new Set(dataset.files.map((file) => file.id));
    let counted = 0;
    for (const folder of dataset.folders) {
      for (const fileId of folder.childFileIds) {
        expect(fileIds.has(fileId)).toBe(true);
        counted += 1;
      }
    }
    expect(counted).toBe(3_000);
  });

  it("rejects invalid file counts", () => {
    expect(() => generateDemoDataset({ files: 0 })).toThrow();
    expect(() => generateDemoDataset({ files: 500_001 })).toThrow();
  });
});
