import { describe, expect, it } from "vitest";
import { buildProjectDataset } from "../project/datasetAdapter";
import { searchLocal } from "./useSearch";
import type { PageFileNode, PageFolderNode, ProjectSummary } from "../../types";

const summary: ProjectSummary = {
  id: "p", name: "demo", root: "/tmp/demo", files: 2, folders: 2,
  totalBytes: 10, maxDepth: 1, exclusions: [], truncated: false,
  scanMs: 1, revision: 1, openedAt: "2026-01-01T00:00:00Z",
};
const folder: PageFolderNode = { id: "d0", type: "folder", name: "demo", path: "", depth: 0, stats: { folders: 1, files: 2, totalBytes: 10 } };
const src: PageFolderNode = { id: "d1", type: "folder", name: "Source", path: "src", parentId: "d0", depth: 1, stats: { folders: 0, files: 2, totalBytes: 10 } };
const a: PageFileNode = { id: "f1", type: "file", name: "Main.TS", path: "src/main.ts", parentId: "d1", depth: 2, extension: ".ts", kind: "typescript", language: "TypeScript", size: 7 };
const b: PageFileNode = { id: "f2", type: "file", name: "notes.md", path: "src/notes.md", parentId: "d1", depth: 2, extension: ".md", kind: "markdown", language: "Markdown", size: 3 };

describe("local search", () => {
  it("is case-insensitive and includes folders", () => {
    const dataset = buildProjectDataset([folder, src, a, b], summary);
    const results = searchLocal(dataset, "source", "", 10);
    expect(results.map((result) => result.path)).toContain("src");
    const files = searchLocal(dataset, "MAIN", "", 10);
    expect(files[0]?.path).toBe("src/main.ts");
  });
  it("filters by extension", () => {
    const dataset = buildProjectDataset([folder, src, a, b], summary);
    const results = searchLocal(dataset, "s", ".md", 10);
    expect(results).toHaveLength(1);
    expect(results[0]?.path).toBe("src/notes.md");
  });
});
