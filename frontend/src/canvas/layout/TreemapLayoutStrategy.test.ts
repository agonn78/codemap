import { describe, expect, it } from "vitest";
import type { Rect } from "../../types";
import type { LayoutResult } from "../../types/layout";
import { generateDemoDataset } from "../../features/demo/generateDemoDataset";
import { buildSyntheticDataset } from "./layoutFixtures";
import { TreemapLayoutStrategy } from "./TreemapLayoutStrategy";

const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width - 0.001 &&
  a.x + a.width > b.x + 0.001 &&
  a.y < b.y + b.height - 0.001 &&
  a.y + a.height > b.y + 0.001;

function boxesSignature(layout: LayoutResult): string {
  return [...layout.boxes.values()]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((box) => [box.id, box.x, box.y, box.width, box.height].join(":"))
    .join("|");
}

describe("TreemapLayoutStrategy", () => {
  it("is deterministic for the same dataset", () => {
    const first = generateDemoDataset({ files: 900, seed: 42 });
    const second = generateDemoDataset({ files: 900, seed: 42 });
    const strategy = new TreemapLayoutStrategy();

    const layoutA = strategy.compute(first);
    const layoutB = strategy.compute(second);

    expect(boxesSignature(layoutA)).toBe(boxesSignature(layoutB));
    expect(layoutA.files).toHaveLength(900);
    expect(layoutA.folders).toHaveLength(first.stats.folders);
    expect(layoutA.strategy).toBe("treemap-v1");
  });

  it("keeps all direct children inside their folder without overlap", () => {
    const dataset = generateDemoDataset({ files: 700, seed: 7 });
    const layout = new TreemapLayoutStrategy().compute(dataset);

    for (const folder of dataset.folders) {
      const parent = layout.boxes.get(folder.id);
      if (!parent || parent.kind !== "folder") continue;
      const childIds = [...folder.childFolderIds, ...folder.childFileIds];
      const childBoxes = childIds
        .map((id) => layout.boxes.get(id))
        .filter((box): box is NonNullable<typeof box> => box !== undefined);

      for (const child of childBoxes) {
        expect(child.x).toBeGreaterThanOrEqual(parent.content.x - 0.01);
        expect(child.y).toBeGreaterThanOrEqual(parent.content.y - 0.01);
        expect(child.x + child.width).toBeLessThanOrEqual(
          parent.content.x + parent.content.width + 0.01,
        );
        expect(child.y + child.height).toBeLessThanOrEqual(
          parent.content.y + parent.content.height + 0.01,
        );
      }

      for (let index = 0; index < childBoxes.length; index += 1) {
        for (let other = index + 1; other < childBoxes.length; other += 1) {
          const a = childBoxes[index];
          const b = childBoxes[other];
          if (!a || !b) continue;
          expect(intersects(a, b)).toBe(false);
        }
      }
    }
  });

  it("keeps the map compact at 10 000 files", () => {
    const dataset = generateDemoDataset({ files: 10_000, seed: 20_260_117 });
    const layout = new TreemapLayoutStrategy().compute(dataset);
    const aspect = layout.bounds.width / layout.bounds.height;

    expect(aspect).toBeGreaterThan(1.2);
    expect(aspect).toBeLessThan(1.85);
    expect(layout.bounds.width * layout.bounds.height).toBeLessThan(400_000_000);
  });

  it("places folders and files inside the root bounds", () => {
    const dataset = buildSyntheticDataset({
      name: "root",
      folders: [
        { name: "alpha", files: [{ name: "a.ts" }, { name: "b.ts" }] },
        { name: "beta", files: [{ name: "c.ts" }, { name: "d.ts" }] },
      ],
    });
    const layout = new TreemapLayoutStrategy().compute(dataset);
    const root = layout.rootBox;
    for (const box of layout.boxes.values()) {
      expect(box.x).toBeGreaterThanOrEqual(root.x);
      expect(box.y).toBeGreaterThanOrEqual(root.y);
      expect(box.x + box.width).toBeLessThanOrEqual(root.x + root.width + 0.01);
      expect(box.y + box.height).toBeLessThanOrEqual(root.y + root.height + 0.01);
    }
  });

  it("handles zero-byte and missing-size files without NaN geometry", () => {
    const dataset = buildSyntheticDataset({
      name: "root",
      folders: [{ name: "empty", files: [{ name: "zero.txt", size: 0 }, { name: "one.txt", size: 1 }] }],
    });
    const layout = new TreemapLayoutStrategy().compute(dataset);
    expect(Number.isFinite(layout.bounds.width)).toBe(true);
    expect(Number.isFinite(layout.bounds.height)).toBe(true);
    for (const box of layout.boxes.values()) {
      expect(Number.isFinite(box.x)).toBe(true);
      expect(Number.isFinite(box.y)).toBe(true);
      expect(Number.isFinite(box.width)).toBe(true);
      expect(Number.isFinite(box.height)).toBe(true);
    }
  });

  it("stays unchanged when the same dataset is recomputed", () => {
    const dataset = buildSyntheticDataset({
      name: "root",
      folders: [{ name: "alpha", files: [{ name: "a.ts" }, { name: "b.ts" }] }],
    });
    const strategy = new TreemapLayoutStrategy();
    const first = strategy.compute(dataset);
    const second = strategy.compute(dataset);
    expect(boxesSignature(second)).toBe(boxesSignature(first));
  });
});
