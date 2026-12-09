import { Graphics } from "pixi.js";
import type { Camera } from "../camera/Camera";
import { DARK_CANVAS_PALETTE, type CanvasPalette } from "./theme";

const TARGET_SPACING_PX = 64;
const PAN_MARGIN_VIEWPORTS = 1.25;

function niceStep(worldSpacing: number): number {
  const exponent = Math.floor(Math.log10(Math.max(0.0001, worldSpacing)));
  const power = Math.pow(10, exponent);
  const normalized = worldSpacing / power;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return factor * power;
}

/**
 * World-space adaptive grid. The geometry is anchored in world coordinates and
 * only rebuilt when the zoom changes or the camera leaves the padded drawing
 * area, so panning is a pure container transform with no Graphics churn.
 */
export class GridLayer {
  readonly graphics = new Graphics();
  private palette: CanvasPalette = DARK_CANVAS_PALETTE;
  private drawn: {
    zoom: number;
    step: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;

  setPalette(palette: CanvasPalette): void {
    this.palette = palette;
    this.drawn = null;
  }

  /** Returns true when geometry was rebuilt. */
  draw(camera: Camera): boolean {
    const zoom = camera.zoom;
    const step = niceStep(TARGET_SPACING_PX / zoom);
    const viewWidth = camera.width / zoom;
    const viewHeight = camera.height / zoom;
    const marginX = viewWidth * PAN_MARGIN_VIEWPORTS;
    const marginY = viewHeight * PAN_MARGIN_VIEWPORTS;

    if (this.drawn && this.isStillCovered(camera, viewWidth, viewHeight)) {
      // A small zoom variation keeps the same world-anchored grid: the line
      // spacing drifts by a few percent instead of rebuilding every frame.
      const ratio = Math.abs(zoom - this.drawn.zoom) / this.drawn.zoom;
      if (this.drawn.step === step && ratio < 0.05) return false;
    }

    const x = camera.x - marginX;
    const y = camera.y - marginY;
    const width = viewWidth + marginX * 2;
    const height = viewHeight + marginY * 2;
    const graphics = this.graphics;
    graphics.clear();

    const startX = Math.floor(x / step);
    const endX = Math.ceil((x + width) / step);
    const startY = Math.floor(y / step);
    const endY = Math.ceil((y + height) / step);
    const majorEvery = 5;
    const lineWidth = 1 / zoom;

    // Two stroke batches (minor then major) instead of one per line: the GPU
    // sees two draw calls rather than a hundred.
    for (const major of [false, true]) {
      for (let index = startX; index <= endX; index += 1) {
        if ((index % majorEvery === 0) !== major) continue;
        const worldX = index * step;
        graphics.moveTo(worldX, y).lineTo(worldX, y + height);
      }
      for (let index = startY; index <= endY; index += 1) {
        if ((index % majorEvery === 0) !== major) continue;
        const worldY = index * step;
        graphics.moveTo(x, worldY).lineTo(x + width, worldY);
      }
      graphics.stroke({
        width: lineWidth,
        color: major ? this.palette.gridMajor : this.palette.gridMinor,
        alpha: major ? this.palette.gridMajorAlpha : this.palette.gridMinorAlpha,
      });
    }

    this.drawn = { zoom, step, x, y, width, height };
    return true;
  }

  private isStillCovered(camera: Camera, viewWidth: number, viewHeight: number): boolean {
    const drawn = this.drawn;
    if (!drawn) return false;
    if (drawn.width !== camera.width || drawn.height !== camera.height) return false;
    // The camera may pan inside the padded area without a rebuild.
    const left = camera.x - viewWidth / 2;
    const right = camera.x + viewWidth / 2;
    const top = camera.y - viewHeight / 2;
    const bottom = camera.y + viewHeight / 2;
    return (
      left > drawn.x &&
      right < drawn.x + drawn.width &&
      top > drawn.y &&
      bottom < drawn.y + drawn.height
    );
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
