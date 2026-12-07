import { describe, expect, it } from "vitest";
import { buildBreadcrumb, NavigationHistory } from "./navigationHistory";
import type { CodeMapDataset, CodeMapNode } from "../../types";

function camera(x: number, zoom = 1) {
  return { x, y: 0, zoom };
}

describe("NavigationHistory", () => {
  it("pushes, goes back and forward", () => {
    const history = new NavigationHistory();
    history.push({ camera: camera(0), selectionId: null });
    history.push({ camera: camera(10), selectionId: "f1" });
    expect(history.canBack).toBe(true);
    expect(history.back()?.camera.x).toBe(0);
    expect(history.canForward).toBe(true);
    expect(history.forward()?.selectionId).toBe("f1");
  });

  it("drops the forward branch after a new push", () => {
    const history = new NavigationHistory();
    history.push({ camera: camera(0), selectionId: null });
    history.push({ camera: camera(10), selectionId: "a" });
    history.push({ camera: camera(20), selectionId: "b" });
    history.back();
    history.push({ camera: camera(30), selectionId: "c" });
    expect(history.forward()).toBeNull();
    expect(history.current()?.selectionId).toBe("c");
  });

  it("ignores duplicates and caps its size", () => {
    const history = new NavigationHistory(3);
    history.push({ camera: camera(0), selectionId: null });
    history.push({ camera: camera(0), selectionId: null });
    expect(history.size).toBe(1);
    history.push({ camera: camera(1), selectionId: "a" });
    history.push({ camera: camera(2), selectionId: "b" });
    history.push({ camera: camera(3), selectionId: "c" });
    expect(history.size).toBe(3);
    expect(history.current()?.camera.x).toBe(3);
    expect(history.back()?.camera.x).toBe(2);
  });

  it("keeps distinct reading line targets", () => {
    const history = new NavigationHistory();
    history.push({ camera: camera(0), selectionId: "f", activatedId: "f", line: 10 });
    history.push({ camera: camera(0), selectionId: "f", activatedId: "f", line: 42 });
    expect(history.size).toBe(2);
    expect(history.back()?.line).toBe(10);
  });

  it("resets to a single entry", () => {
    const history = new NavigationHistory();
    history.push({ camera: camera(0), selectionId: null });
    history.reset({ camera: camera(5), selectionId: "x" });
    expect(history.canBack).toBe(false);
    expect(history.current()?.camera.x).toBe(5);
  });
});

describe("buildBreadcrumb", () => {
  const nodes = new Map<string, CodeMapNode>();
  nodes.set("root", { id: "root", type: "folder", name: "src", path: "", parentId: null, depth: 0, stats: { files: 1, folders: 2, totalBytes: 1 }, childFolderIds: [], childFileIds: [] } as unknown as CodeMapNode);
  nodes.set("a", { id: "a", type: "folder", name: "app", path: "app", parentId: "root", depth: 1, stats: { files: 1, folders: 0, totalBytes: 1 }, childFolderIds: [], childFileIds: [] } as unknown as CodeMapNode);
  nodes.set("f", { id: "f", type: "file", name: "main.ts", path: "app/main.ts", parentId: "a", depth: 2, extension: ".ts", kind: "typescript", language: "TypeScript", size: 10 } as unknown as CodeMapNode);
  const dataset = { projectName: "demo", rootId: "root", byId: nodes } as unknown as CodeMapDataset;

  it("returns the chain from root to selection", () => {
    expect(buildBreadcrumb(dataset, "f").map((item) => item.name)).toEqual([
      "demo",
      "app",
      "main.ts",
    ]);
  });

  it("returns the root when nothing is selected", () => {
    expect(buildBreadcrumb(dataset, null).map((item) => item.name)).toEqual(["demo"]);
  });

  it("truncates long chains around the tail", () => {
    const chain = buildBreadcrumb(dataset, "f", 2);
    expect(chain[0]?.name).toBe("demo");
    expect(chain[1]?.name).toBe("main.ts");
  });
});