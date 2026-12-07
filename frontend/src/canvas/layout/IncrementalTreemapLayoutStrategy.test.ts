import { describe, expect, it } from "vitest";
import type { CodeMapDataset, FileNode, FolderNode } from "../../types";
import { IncrementalTreemapLayoutStrategy } from "./IncrementalTreemapLayoutStrategy";

interface FixtureFolder {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly folderIds: string[];
  readonly fileIds: string[];
}

interface FixtureFile {
  readonly id: string;
  readonly name: string;
  readonly parentId: string;
  readonly size: number;
}

function makeDataset(folders: FixtureFolder[], files: FixtureFile[]): CodeMapDataset {
  const folderNodes: FolderNode[] = folders.map((folder) => ({
    id: folder.id,
    type: "folder",
    name: folder.name,
    path: folder.id === "d0" ? "" : folder.name,
    parentId: folder.parentId,
    depth: folder.parentId === null ? 0 : 1,
    childFolderIds: folder.folderIds,
    childFileIds: folder.fileIds,
    stats: {
      folders: folder.folderIds.length,
      files: folder.fileIds.length,
      totalBytes: folder.fileIds.reduce(
        (sum, fileId) => sum + (files.find((file) => file.id === fileId)?.size ?? 0),
        0,
      ),
    },
  }));
  const fileNodes: FileNode[] = files.map((file) => ({
    id: file.id,
    type: "file",
    name: file.name,
    path: file.name,
    parentId: file.parentId,
    extension: ".ts",
    kind: "typescript",
    language: "TypeScript",
    size: file.size,
  }));
  const byId = new Map([...folderNodes, ...fileNodes].map((node) => [node.id, node]));
  return {
    projectName: "incremental",
    rootId: "d0",
    seed: 1,
    folders: folderNodes,
    files: fileNodes,
    byId,
    stats: {
      folders: folderNodes.length,
      files: fileNodes.length,
      totalBytes: fileNodes.reduce((sum, file) => sum + file.size, 0),
      maxDepth: 1,
    },
    source: "demo",
  };
}

function baseFixture(): { folders: FixtureFolder[]; files: FixtureFile[] } {
  return {
    folders: [
      { id: "d0", name: "root", parentId: null, folderIds: ["d1", "d2", "d3"], fileIds: [] },
      { id: "d1", name: "a", parentId: "d0", folderIds: [], fileIds: ["f1", "f2"] },
      { id: "d2", name: "b", parentId: "d0", folderIds: [], fileIds: ["f3"] },
      { id: "d3", name: "c", parentId: "d0", folderIds: [], fileIds: ["f4"] },
    ],
    files: [
      { id: "f1", name: "a1.ts", parentId: "d1", size: 1000 },
      { id: "f2", name: "a2.ts", parentId: "d1", size: 2000 },
      { id: "f3", name: "b1.ts", parentId: "d2", size: 1000 },
      { id: "f4", name: "c1.ts", parentId: "d3", size: 1000 },
    ],
  };
}

describe("IncrementalTreemapLayoutStrategy", () => {
  it("preserves untouched folders and repacks only the changed folder", () => {
    const fixture = baseFixture();
    const strategy = new IncrementalTreemapLayoutStrategy();
    const before = strategy.compute(makeDataset(fixture.folders, fixture.files));
    expect(before.mode).toBe("full");

    const changedFolders = fixture.folders.map((folder) =>
      folder.id === "d1" ? { ...folder, fileIds: [...folder.fileIds, "f5"] } : folder,
    );
    const changedFiles = [
      ...fixture.files,
      { id: "f5", name: "a3.ts", parentId: "d1", size: 5000 },
    ];
    const after = strategy.compute(makeDataset(changedFolders, changedFiles));

    expect(after.mode).toBe("incremental");
    expect(after.changedFolderIds).toEqual(["d1"]);
    for (const id of ["d0", "d1", "d2", "d3"]) {
      expect(after.boxes.get(id)).toMatchObject({
        x: before.boxes.get(id)?.x,
        y: before.boxes.get(id)?.y,
        width: before.boxes.get(id)?.width,
        height: before.boxes.get(id)?.height,
      });
    }
    expect(after.boxes.get("f3")).toMatchObject({ x: before.boxes.get("f3")?.x, y: before.boxes.get("f3")?.y });
    expect(after.boxes.get("f5")).toBeDefined();
  });

  it("handles removals, new subfolders and keeps siblings stable", () => {
    const fixture = baseFixture();
    const strategy = new IncrementalTreemapLayoutStrategy();
    const first = strategy.compute(makeDataset(fixture.folders, fixture.files));

    const removedFolders = fixture.folders.map((folder) =>
      folder.id === "d1" ? { ...folder, fileIds: ["f1"] } : folder,
    );
    const second = strategy.compute(
      makeDataset(removedFolders, fixture.files.filter((file) => file.id !== "f2")),
    );
    expect(second.mode).toBe("incremental");
    expect(second.boxes.has("f2")).toBe(false);
    expect(second.boxes.get("d2")).toMatchObject({ x: first.boxes.get("d2")?.x, y: first.boxes.get("d2")?.y });

    const withSubfolder = [
      ...removedFolders.map((folder) =>
        folder.id === "d1" ? { ...folder, folderIds: ["d4"] } : folder,
      ),
      { id: "d4", name: "nested", parentId: "d1", folderIds: [], fileIds: ["f6"] },
    ];
    const files = [
      ...fixture.files.filter((file) => file.id !== "f2"),
      { id: "f6", name: "nested.ts", parentId: "d4", size: 900 },
    ];
    const third = strategy.compute(makeDataset(withSubfolder, files));
    expect(third.mode).toBe("incremental");
    expect(third.boxes.has("d4")).toBe(true);
    expect(third.boxes.get("d2")).toMatchObject({ x: first.boxes.get("d2")?.x, y: first.boxes.get("d2")?.y });
  });

  it("falls back to a full layout on large churn", () => {
    const fixture = baseFixture();
    const strategy = new IncrementalTreemapLayoutStrategy(undefined, 0.01);
    strategy.compute(makeDataset(fixture.folders, fixture.files));
    const changedFolders = fixture.folders.map((folder) => ({
      ...folder,
      fileIds: folder.id === "d0" ? folder.fileIds : [...folder.fileIds, "extra-" + folder.id],
    }));
    const changedFiles = [
      ...fixture.files,
      { id: "extra-d1", name: "x1.ts", parentId: "d1", size: 10 },
      { id: "extra-d2", name: "x2.ts", parentId: "d2", size: 10 },
      { id: "extra-d3", name: "x3.ts", parentId: "d3", size: 10 },
    ];
    const layout = strategy.compute(makeDataset(changedFolders, changedFiles));
    expect(layout.mode).toBe("full");
  });

  it("returns the same boxes when the structure is unchanged", () => {
    const fixture = baseFixture();
    const strategy = new IncrementalTreemapLayoutStrategy();
    const first = strategy.compute(makeDataset(fixture.folders, fixture.files));
    const second = strategy.compute(makeDataset(fixture.folders, fixture.files));
    expect(second.mode).toBe("incremental");
    expect(second.changedFolderIds).toEqual([]);
    expect([...second.boxes.entries()]).toEqual([...first.boxes.entries()]);
  });
});
