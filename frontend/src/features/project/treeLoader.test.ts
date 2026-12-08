import { describe, expect, it } from "vitest";
import type { PageNode, ProjectSummary, TreePage } from "../../types";
import { loadTreePages } from "./treeLoader";

const project: ProjectSummary = {
  id: "p1",
  name: "project",
  root: "/tmp/project",
  revision: 3,
  files: 8,
  folders: 1,
  totalBytes: 0,
  maxDepth: 3,
  scanMs: 0,
  exclusions: [],
  truncated: false,
  openedAt: "2026-01-01T00:00:00Z",
} as ProjectSummary;

function node(id: string): PageNode {
  return {
    id,
    type: "file",
    name: id + ".ts",
    path: id + ".ts",
    parentId: "root",
    extension: ".ts",
    kind: "typescript",
    language: "TypeScript",
    size: 1,
  } as PageNode;
}

function page(offset: number, limit: number, total: number): TreePage {
  const count = Math.max(0, Math.min(limit, total - offset));
  return {
    project,
    revision: project.revision,
    total,
    offset,
    limit,
    nodes: Array.from({ length: count }, (_, index) => node(String(offset + index))),
  } as TreePage;
}

describe("loadTreePages", () => {
  it("assembles pages in order while fetching concurrently", async () => {
    let active = 0;
    let maxActive = 0;
    const result = await loadTreePages(
      async (offset, limit) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, offset === 3 ? 5 : 1));
        active -= 1;
        return page(offset, limit, 9);
      },
      { pageSize: 3, concurrency: 3 },
    );

    expect(result?.nodes.map((item) => item.id)).toEqual([
      "0", "1", "2", "3", "4", "5", "6", "7", "8",
    ]);
    expect(result?.total).toBe(9);
    expect(maxActive).toBeGreaterThan(1);
  });

  it("stops when the operation is cancelled", async () => {
    let calls = 0;
    const result = await loadTreePages(
      async (offset, limit) => {
        calls += 1;
        return page(offset, limit, 9);
      },
      {
        pageSize: 3,
        concurrency: 3,
        isCancelled: () => calls >= 1,
      },
    );
    expect(result).toBeNull();
  });
});
