import { Graphics } from "pixi.js";
import type { Camera } from "../camera/Camera";
import { DARK_CANVAS_PALETTE, type CanvasPalette } from "./theme";

const TARGET_SPACING_PX = 64;

function niceStep(worldSpacing: number): number {
  const exponent = Math.floor(Math.log10(Math.max(0.0001, worldSpacing)));
  const power = Math.pow(10, exponent);
  const normalized = worldSpacing / power;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return factor * power;
}

/** Adaptive, screen-space grid drawn from the camera projection. */
export class GridLayer {
  readonly graphics = new Graphics();
  private palette: CanvasPalette = DARK_CANVAS_PALETTE;

  setPalette(palette: CanvasPalette): void {
    this.palette = palette;
  }

  draw(camera: Camera): void {
    const graphics = this.graphics;
    graphics.clear();

    const step = niceStep(TARGET_SPACING_PX / camera.zoom);
    const left = camera.x - camera.width / (2 * camera.zoom);
    const right = camera.x + camera.width / (2 * camera.zoom);
    const top = camera.y - camera.height / (2 * camera.zoom);
    const bottom = camera.y + camera.height / (2 * camera.zoom);

    const startX = Math.floor(left / step);
    const endX = Math.ceil(right / step);
    const startY = Math.floor(top / step);
    const endY = Math.ceil(bottom / step);
    const majorEvery = 5;

    for (let index = startX; index <= endX; index += 1) {
      const screenX = (index * step - camera.x) * camera.zoom + camera.width / 2;
      const major = index % majorEvery === 0;
      graphics.moveTo(screenX, 0).lineTo(screenX, camera.height);
      graphics.stroke({
        width: 1,
        color: major ? this.palette.gridMajor : this.palette.gridMinor,
        alpha: major ? this.palette.gridMajorAlpha : this.palette.gridMinorAlpha,
      });
    }

    for (let index = startY; index <= endY; index += 1) {
      const screenY = (index * step - camera.y) * camera.zoom + camera.height / 2;
      const major = index % majorEvery === 0;
      graphics.moveTo(0, screenY).lineTo(camera.width, screenY);
      graphics.stroke({
        width: 1,
        color: major ? this.palette.gridMajor : this.palette.gridMinor,
        alpha: major ? this.palette.gridMajorAlpha : this.palette.gridMinorAlpha,
      });
    }
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
