import { describe, expect, it } from "vitest";
import type { PageFolderNode, PageFileNode, ProjectSummary } from "../../types";
import { buildProjectDataset, mergeFileUpdates } from "./datasetAdapter";

const project: ProjectSummary = {
  id: "p_1",
  name: "demo",
  root: "/tmp/demo",
  files: 2,
  folders: 2,
  totalBytes: 30,
  maxDepth: 2,
  exclusions: [],
  truncated: false,
  scanMs: 2,
  revision: 1,
  openedAt: "2026-01-01T00:00:00Z",
};

const root: PageFolderNode = {
  id: "d0",
  type: "folder",
  name: "demo",
  path: "",
  depth: 0,
  stats: { folders: 1, files: 2, totalBytes: 30 },
};

const src: PageFolderNode = {
  id: "d1",
  type: "folder",
  name: "src",
  path: "src",
  parentId: "d0",
  depth: 1,
  stats: { folders: 0, files: 2, totalBytes: 30 },
};

const main: PageFileNode = {
  id: "f1",
  type: "file",
  name: "main.ts",
  path: "src/main.ts",
  parentId: "d1",
  depth: 2,
  extension: ".ts",
  kind: "typescript",
  language: "TypeScript",
  size: 20,
  modifiedAt: "2026-01-01T00:00:00Z",
};

const util: PageFileNode = {
  id: "f2",
  type: "file",
  name: "util.ts",
  path: "src/util.ts",
  parentId: "d1",
  depth: 2,
  extension: ".ts",
  kind: "typescript",
  language: "TypeScript",
  size: 10,
  modifiedAt: "2026-01-01T00:00:00Z",
};

describe("project dataset adapter", () => {
  it("rebuilds a typed dataset from flat pages", () => {
    const dataset = buildProjectDataset([root, src, util, main], project);
    expect(dataset.source).toBe("project");
    expect(dataset.seed).toBeNull();
    expect(dataset.rootId).toBe("d0");
    expect(dataset.projectId).toBe("p_1");
    expect(dataset.files).toHaveLength(2);
    expect(dataset.folders).toHaveLength(2);
    expect(dataset.byId.get("f1")?.type).toBe("file");
    const rootFolder = dataset.byId.get("d0");
    expect(rootFolder?.type).toBe("folder");
    if (rootFolder?.type === "folder") {
      expect(rootFolder.childFolderIds).toEqual(["d1"]);
    }
    const sourceFolder = dataset.byId.get("d1");
    if (sourceFolder?.type === "folder") {
      expect(sourceFolder.childFileIds).toEqual(["f1", "f2"]);
      expect(sourceFolder.childFileIds.map((id) => dataset.byId.get(id)?.name)).toEqual([
        "main.ts",
        "util.ts",
      ]);
    }
  });

  it("merges file metadata updates and propagates byte totals", () => {
    const dataset = buildProjectDataset([root, src, util, main], project);
    const updated: PageFileNode = { ...main, size: 50, modifiedAt: "2026-01-02T00:00:00Z" };
    const merged = mergeFileUpdates(dataset, [updated], 4);
    expect(merged.files.find((file) => file.id === "f1")?.size).toBe(50);
    expect(merged.stats.totalBytes).toBe(60);
    const mergedSrc = merged.byId.get("d1");
    const mergedRoot = merged.byId.get("d0");
    expect(mergedSrc?.type).toBe("folder");
    if (mergedSrc?.type === "folder") {
      expect(mergedSrc.stats.totalBytes).toBe(60);
    }
    if (mergedRoot?.type === "folder") {
      expect(mergedRoot.stats.totalBytes).toBe(60);
    }
    expect(merged.revision).toBe(4);
  });
});
