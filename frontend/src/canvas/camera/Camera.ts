import type { CameraState, Rect, Vec2 } from "../../types";

export const MIN_ZOOM = 0.008;
export const MAX_ZOOM = 8;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const finite = (value: number): boolean => Number.isFinite(value);

const validRect = (rect: Rect): boolean =>
  finite(rect.x) && finite(rect.y) && finite(rect.width) && finite(rect.height) && rect.width > 0 && rect.height > 0;

export interface CameraOptions {
  readonly minZoom?: number;
  readonly maxZoom?: number;
}

/**
 * Camera state in world coordinates. The camera is deliberately independent from
 * PixiJS: it can be tested, serialized and reused by another renderer.
 */
export class Camera {
  private centerX = 0;
  private centerY = 0;
  private currentZoom = 1;
  private viewportWidth = 1;
  private viewportHeight = 1;

  private readonly minZoom: number;
  private readonly maxZoom: number;

  constructor(options: CameraOptions = {}) {
    this.minZoom = options.minZoom ?? MIN_ZOOM;
    this.maxZoom = options.maxZoom ?? MAX_ZOOM;
  }

  get x(): number {
    return this.centerX;
  }

  get y(): number {
    return this.centerY;
  }

  get zoom(): number {
    return this.currentZoom;
  }

  get width(): number {
    return this.viewportWidth;
  }

  get height(): number {
    return this.viewportHeight;
  }

  setViewport(width: number, height: number): void {
    if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return;
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
  }

  setState(state: Pick<CameraState, "x" | "y" | "zoom">): void {
    if (!finite(state.x) || !finite(state.y) || !finite(state.zoom) || state.zoom <= 0) return;
    this.centerX = state.x;
    this.centerY = state.y;
    this.currentZoom = clamp(state.zoom, this.minZoom, this.maxZoom);
  }

  ensureValid(fallback?: Rect): void {
    if (
      finite(this.centerX) &&
      finite(this.centerY) &&
      finite(this.currentZoom) &&
      this.currentZoom > 0
    ) {
      return;
    }
    if (fallback && validRect(fallback)) {
      const target = this.computeFitTarget(fallback, 56, 2.5);
      this.centerX = target.x;
      this.centerY = target.y;
      this.currentZoom = target.zoom;
      return;
    }
    this.centerX = 0;
    this.centerY = 0;
    this.currentZoom = 1;
  }

  centerOn(x: number, y: number): void {
    this.centerX = x;
    this.centerY = y;
  }

  screenToWorld(screenX: number, screenY: number): Vec2 {
    return {
      x: this.centerX + (screenX - this.viewportWidth / 2) / this.currentZoom,
      y: this.centerY + (screenY - this.viewportHeight / 2) / this.currentZoom,
    };
  }

  worldToScreen(worldX: number, worldY: number): Vec2 {
    return {
      x: (worldX - this.centerX) * this.currentZoom + this.viewportWidth / 2,
      y: (worldY - this.centerY) * this.currentZoom + this.viewportHeight / 2,
    };
  }

  /**
   * Moves the visible content by a screen-space delta. A drag of +10px on both
   * axes therefore moves the map 10px to the right and down.
   */
  panByScreen(dx: number, dy: number): void {
    if (!finite(dx) || !finite(dy)) return;
    this.centerX -= dx / this.currentZoom;
    this.centerY -= dy / this.currentZoom;
  }

  /**
   * Zooms while keeping the world point under the screen anchor fixed.
   */
  zoomAt(factor: number, anchorScreen: Vec2): void {
    if (!finite(factor) || factor <= 0) return;
    if (!finite(anchorScreen.x) || !finite(anchorScreen.y)) return;
    const anchorWorld = this.screenToWorld(anchorScreen.x, anchorScreen.y);
    const nextZoom = clamp(this.currentZoom * factor, this.minZoom, this.maxZoom);
    if (nextZoom === this.currentZoom) return;

    this.currentZoom = nextZoom;
    this.centerX =
      anchorWorld.x - (anchorScreen.x - this.viewportWidth / 2) / nextZoom;
    this.centerY =
      anchorWorld.y - (anchorScreen.y - this.viewportHeight / 2) / nextZoom;
  }

  zoomTo(zoom: number, anchorScreen?: Vec2): void {
    if (!finite(zoom)) return;
    if (anchorScreen && (!finite(anchorScreen.x) || !finite(anchorScreen.y))) return;
    const nextZoom = clamp(zoom, this.minZoom, this.maxZoom);
    if (nextZoom === this.currentZoom) return;

    const anchor = anchorScreen ?? {
      x: this.viewportWidth / 2,
      y: this.viewportHeight / 2,
    };
    const anchorWorld = this.screenToWorld(anchor.x, anchor.y);
    this.currentZoom = nextZoom;
    this.centerX =
      anchorWorld.x - (anchor.x - this.viewportWidth / 2) / nextZoom;
    this.centerY =
      anchorWorld.y - (anchor.y - this.viewportHeight / 2) / nextZoom;
  }

  computeFitTarget(
    rect: Rect,
    paddingPixels = 80,
    maxZoom = 2.5,
  ): { x: number; y: number; zoom: number } {
    if (!validRect(rect) || !finite(paddingPixels) || !finite(maxZoom)) {
      return { x: this.centerX, y: this.centerY, zoom: this.currentZoom };
    }
    const availableWidth = Math.max(1, this.viewportWidth - paddingPixels * 2);
    const availableHeight = Math.max(1, this.viewportHeight - paddingPixels * 2);
    return {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      zoom: clamp(
        Math.min(availableWidth / rect.width, availableHeight / rect.height),
        this.minZoom,
        Math.min(maxZoom, this.maxZoom),
      ),
    };
  }

  fitRect(rect: Rect, paddingPixels = 80, maxZoom = 2.5): void {
    const target = this.computeFitTarget(rect, paddingPixels, maxZoom);
    this.currentZoom = target.zoom;
    this.centerX = target.x;
    this.centerY = target.y;
  }

  zoomToRect(rect: Rect, paddingPixels = 96, maxZoom = 2.4): void {
    this.fitRect(rect, paddingPixels, maxZoom);
  }

  computeZoomAtTarget(
    factor: number,
    anchorScreen: Vec2,
  ): { x: number; y: number; zoom: number } {
    if (!finite(factor) || factor <= 0 || !finite(anchorScreen.x) || !finite(anchorScreen.y)) {
      return { x: this.centerX, y: this.centerY, zoom: this.currentZoom };
    }
    const anchorWorld = this.screenToWorld(anchorScreen.x, anchorScreen.y);
    const nextZoom = clamp(this.currentZoom * factor, this.minZoom, this.maxZoom);
    return {
      x: anchorWorld.x - (anchorScreen.x - this.viewportWidth / 2) / nextZoom,
      y: anchorWorld.y - (anchorScreen.y - this.viewportHeight / 2) / nextZoom,
      zoom: nextZoom,
    };
  }

  getVisibleWorldRect(marginPixels = 0): Rect {
    const margin = marginPixels / this.currentZoom;
    const width = this.viewportWidth / this.currentZoom;
    const height = this.viewportHeight / this.currentZoom;
    return {
      x: this.centerX - width / 2 - margin,
      y: this.centerY - height / 2 - margin,
      width: width + margin * 2,
      height: height + margin * 2,
    };
  }

  snapshot(): CameraState {
    return {
      x: this.centerX,
      y: this.centerY,
      zoom: this.currentZoom,
      viewportWidth: this.viewportWidth,
      viewportHeight: this.viewportHeight,
    };
  }

  /** Fills a reusable state object; used by the render loop to avoid garbage. */
  snapshotInto(target: MutableCameraState): MutableCameraState {
    target.x = this.centerX;
    target.y = this.centerY;
    target.zoom = this.currentZoom;
    target.viewportWidth = this.viewportWidth;
    target.viewportHeight = this.viewportHeight;
    return target;
  }
}

export interface MutableCameraState {
  x: number;
  y: number;
  zoom: number;
  viewportWidth: number;
  viewportHeight: number;
}
