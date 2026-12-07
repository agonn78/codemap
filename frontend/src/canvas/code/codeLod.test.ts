import { describe, expect, it } from "vitest";
import {
  intersectsViewport,
  planCodeSurface,
  readingRectForSize,
  readingRectForTile,
  selectCodeTiles,
  worldToScreenBox,
  type ViewportCamera,
  type WorldBox,
} from "./codeLod";

const camera: ViewportCamera = {
  x: 0,
  y: 0,
  zoom: 1,
  viewportWidth: 1000,
  viewportHeight: 800,
};

describe("code LOD", () => {
  it("falls back to micro previews for tiny tiles", () => {
    const micro = planCodeSurface(120, 30);
    expect(micro?.compact).toBe(true);
    expect(micro?.headerHeight).toBe(0);
    expect(micro?.fontSize).toBeGreaterThanOrEqual(5);
    expect(micro?.maxLines).toBeGreaterThanOrEqual(1);
    expect(planCodeSurface(40, 200)?.compact).toBe(true);
    expect(planCodeSurface(10, 8)).toBeNull();
  });

  it("grows from snippet to lines to read", () => {
    const snippet = planCodeSurface(120, 70);
    expect(snippet?.mode).toBe("snippet");
    expect(snippet?.lineNumbers).toBe(false);

    const lines = planCodeSurface(260, 200);
    expect(lines?.mode).toBe("lines");
    expect(lines?.lineNumbers).toBe(true);
    expect(lines?.maxLines ?? 0).toBeGreaterThan(10);

    const read = planCodeSurface(600, 420, { selected: true });
    expect(read?.mode).toBe("read");
    expect(read?.interactive).toBe(true);
    expect(read?.maxLines).toBe(400);
  });

  it("expands a selected file into a reading surface even when its tile is small", () => {
    const expanded = planCodeSurface(120, 70, { selected: true, expanded: true });
    expect(expanded?.mode).toBe("read");
    expect(expanded?.interactive).toBe(true);
    expect(planCodeSurface(120, 70, { selected: false, expanded: true })?.mode).toBe("snippet");
  });

  it("requires selection for the reading surface", () => {
    expect(planCodeSurface(600, 420)?.interactive).toBe(false);
    expect(planCodeSurface(600, 420, { selected: true })?.interactive).toBe(true);
  });

  it("adapts line count to available height", () => {
    const short = planCodeSurface(400, 160);
    const tall = planCodeSurface(400, 420);
    expect(short?.maxLines ?? 0).toBeLessThan(tall?.maxLines ?? 0);
  });

  it("fills the selected tile with a small inset", () => {
    const rect = readingRectForTile(
      { id: "f", x: 50, y: 40, width: 900, height: 700 },
      { width: 1000, height: 800 },
      false,
    );
    expect(rect).toEqual({ x: 52, y: 42, width: 896, height: 696 });
  });

  it("clips the reading card to the visible workspace", () => {
    const rect = readingRectForTile(
      { id: "f", x: -100, y: -50, width: 1400, height: 1000 },
      { width: 1000, height: 800 },
      false,
    );
    expect(rect).toEqual({ x: 2, y: 2, width: 996, height: 796 });
  });

  it("centers a remembered size on the selected tile", () => {
    const rect = readingRectForSize(
      { id: "f", x: 100, y: 100, width: 700, height: 500 },
      { width: 1000, height: 800 },
      { width: 400, height: 300 },
    );
    expect(rect).toEqual({ x: 250, y: 200, width: 400, height: 300 });
  });

  it("uses almost the whole workspace when expanded", () => {
    const rect = readingRectForTile(
      { id: "f", x: 50, y: 40, width: 300, height: 200 },
      { width: 1000, height: 800 },
      true,
    );
    expect(rect).toEqual({ x: 8, y: 8, width: 984, height: 784 });
  });

  it("projects world boxes through the camera", () => {
    const screen = worldToScreenBox({ id: "a", x: -100, y: -50, width: 200, height: 100 }, camera);
    expect(screen).toEqual({ id: "a", x: 400, y: 350, width: 200, height: 100 });
    expect(intersectsViewport(screen, camera)).toBe(true);
    expect(
      intersectsViewport({ id: "b", x: -500, y: 0, width: 100, height: 100 }, camera),
    ).toBe(false);
  });

  it("prioritizes selection and caps the surface count", () => {
    const files: WorldBox[] = [];
    for (let index = 0; index < 16; index++) {
      files.push({
        id: "f" + index,
        x: (index % 4) * 250,
        y: Math.floor(index / 4) * 200,
        width: 240,
        height: 180,
      });
    }
    const gridCamera = { ...camera, x: 500, y: 400 };
    const tiles = selectCodeTiles(files, gridCamera, { maxSurfaces: 6 });
    expect(tiles).toHaveLength(6);

    const selected = selectCodeTiles(files, gridCamera, {
      selectedId: "f15",
      maxSurfaces: 6,
    });
    expect(selected[0]?.id).toBe("f15");

    const all = selectCodeTiles(files, gridCamera, { maxSurfaces: 200 });
    expect(all.length).toBeLessThanOrEqual(64);
  });
});