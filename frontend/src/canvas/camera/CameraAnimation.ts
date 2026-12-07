import type { Camera } from "./Camera";

interface AnimationTarget {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

interface ActiveAnimation {
  readonly from: AnimationTarget;
  readonly to: AnimationTarget;
  readonly startedAt: number;
  readonly duration: number;
}

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/** Small ticker-driven tween used by fit, recenter and double-click navigation. */
export class CameraAnimation {
  private active: ActiveAnimation | null = null;

  get running(): boolean {
    return this.active !== null;
  }

  start(camera: Camera, target: AnimationTarget, durationMs = 420, now = performance.now()): void {
    const state = camera.snapshot();
    this.active = {
      from: { x: state.x, y: state.y, zoom: state.zoom },
      to: target,
      startedAt: now,
      duration: Math.max(1, durationMs),
    };
  }

  cancel(): void {
    this.active = null;
  }

  update(now: number, camera: Camera): boolean {
    if (!this.active) return false;

    const progress = Math.min(1, (now - this.active.startedAt) / this.active.duration);
    const eased = easeOutCubic(progress);
    camera.setState({
      x: this.active.from.x + (this.active.to.x - this.active.from.x) * eased,
      y: this.active.from.y + (this.active.to.y - this.active.from.y) * eased,
      zoom: this.active.from.zoom + (this.active.to.zoom - this.active.from.zoom) * eased,
    });

    if (progress >= 1) this.active = null;
    return true;
  }
}
