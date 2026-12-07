import { describe, expect, it } from "vitest";
import { Camera, MAX_ZOOM, MIN_ZOOM } from "./Camera";

describe("Camera", () => {
  it("round-trips screen and world coordinates", () => {
    const camera = new Camera();
    camera.setViewport(1200, 800);
    camera.setState({ x: 340, y: -120, zoom: 0.75 });

    for (const point of [
      { x: 0, y: 0 },
      { x: 600, y: 400 },
      { x: 1199, y: 799 },
      { x: 43.5, y: 612.25 },
    ]) {
      const world = camera.screenToWorld(point.x, point.y);
      const screen = camera.worldToScreen(world.x, world.y);
      expect(screen.x).toBeCloseTo(point.x, 8);
      expect(screen.y).toBeCloseTo(point.y, 8);
    }
  });

  it("keeps the world point under the cursor fixed while zooming", () => {
    const camera = new Camera();
    camera.setViewport(1400, 900);
    camera.setState({ x: 1000, y: 2000, zoom: 0.4 });
    const anchor = { x: 1050, y: 210 };
    const before = camera.screenToWorld(anchor.x, anchor.y);

    camera.zoomAt(2.3, anchor);

    const after = camera.screenToWorld(anchor.x, anchor.y);
    expect(camera.zoom).toBeCloseTo(0.92, 10);
    expect(after.x).toBeCloseTo(before.x, 8);
    expect(after.y).toBeCloseTo(before.y, 8);
  });

  it("clamps zoom and keeps the anchor invariant at the limit", () => {
    const camera = new Camera();
    camera.setViewport(800, 600);
    camera.setState({ x: 0, y: 0, zoom: MAX_ZOOM });
    const anchor = { x: 700, y: 100 };
    const before = camera.screenToWorld(anchor.x, anchor.y);

    camera.zoomAt(10, anchor);
    expect(camera.zoom).toBe(MAX_ZOOM);
    const after = camera.screenToWorld(anchor.x, anchor.y);
    expect(after.x).toBeCloseTo(before.x, 8);
    expect(after.y).toBeCloseTo(before.y, 8);

    camera.setState({ x: 0, y: 0, zoom: MIN_ZOOM });
    camera.zoomAt(0.01, anchor);
    expect(camera.zoom).toBe(MIN_ZOOM);
  });

  it("pans content by the pointer delta", () => {
    const camera = new Camera();
    camera.setViewport(1000, 700);
    camera.setState({ x: 500, y: 300, zoom: 2 });
    const worldBefore = camera.screenToWorld(500, 350);

    camera.panByScreen(40, -20);

    const worldAfter = camera.screenToWorld(500, 350);
    expect(worldAfter.x).toBeCloseTo(worldBefore.x - 20, 10);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y + 10, 10);
  });

  it("fits a rectangle inside the viewport with padding", () => {
    const camera = new Camera();
    camera.setViewport(1000, 600);
    const rect = { x: 100, y: 200, width: 400, height: 300 };
    camera.fitRect(rect, 50, 4);

    const target = camera.computeFitTarget(rect, 50, 4);
    expect(camera.x).toBeCloseTo(300, 10);
    expect(camera.y).toBeCloseTo(350, 10);
    expect(camera.zoom).toBeCloseTo(target.zoom, 10);

    const topLeft = camera.worldToScreen(rect.x, rect.y);
    const bottomRight = camera.worldToScreen(rect.x + rect.width, rect.y + rect.height);
    expect(topLeft.x).toBeGreaterThanOrEqual(49.9);
    expect(topLeft.y).toBeGreaterThanOrEqual(49.9);
    expect(bottomRight.x).toBeLessThanOrEqual(950.1);
    expect(bottomRight.y).toBeLessThanOrEqual(550.1);
  });

  it("ignores non-finite state and repairs an invalid camera", () => {
    const camera = new Camera();
    camera.setViewport(1000, 700);
    camera.setState({ x: 10, y: 20, zoom: 1 });
    camera.setState({ x: Number.NaN, y: 20, zoom: 1 });
    expect(Number.isFinite(camera.x)).toBe(true);
    camera.setViewport(Number.NaN, 700);
    expect(camera.width).toBe(1000);
    camera.ensureValid({ x: 0, y: 0, width: 100, height: 100 });
    expect(Number.isFinite(camera.zoom)).toBe(true);
  });

  it("computes a zoom target without mutating the camera", () => {
    const camera = new Camera();
    camera.setViewport(800, 600);
    camera.setState({ x: 10, y: 20, zoom: 1 });
    const target = camera.computeZoomAtTarget(2, { x: 700, y: 500 });

    expect(camera.x).toBe(10);
    expect(camera.y).toBe(20);
    expect(camera.zoom).toBe(1);
    expect(target.zoom).toBe(2);

    camera.zoomAt(2, { x: 700, y: 500 });
    expect(camera.x).toBeCloseTo(target.x, 10);
    expect(camera.y).toBeCloseTo(target.y, 10);
  });
});
