import type { Vec2 } from "../../types";
import type { Camera } from "./Camera";

export type CameraChangeReason = "pan" | "zoom" | "pinch" | "wheel";

export interface CameraControllerCallbacks {
  readonly onChange: (reason: CameraChangeReason) => void;
  readonly onTap: (screen: Vec2) => void;
  readonly onDoubleTap: (screen: Vec2) => void;
  readonly onInteractionStart?: () => void;
}

interface PointerState {
  x: number;
  y: number;
}

const DRAG_THRESHOLD = 4;

/**
 * DOM input adapter for the camera. It owns no rendering logic, which keeps
 * input, projection and drawing independently replaceable.
 */
export class CameraController {
  private readonly pointers = new Map<number, PointerState>();
  private dragOrigin: Vec2 | null = null;
  private lastPointer: Vec2 | null = null;
  private dragging = false;
  private pinchDistance = 0;
  private pinchMidpoint: Vec2 = { x: 0, y: 0 };

  constructor(
    private readonly element: HTMLElement,
    private readonly camera: Camera,
    private readonly callbacks: CameraControllerCallbacks,
  ) {
    element.addEventListener("pointerdown", this.handlePointerDown);
    element.addEventListener("pointermove", this.handlePointerMove);
    element.addEventListener("pointerup", this.handlePointerUp);
    element.addEventListener("pointercancel", this.handlePointerUp);
    element.addEventListener("pointerleave", this.handlePointerUp);
    element.addEventListener("wheel", this.handleWheel, { passive: false });
    element.addEventListener("dblclick", this.handleDoubleClick);
  }

  destroy(): void {
    const element = this.element;
    element.removeEventListener("pointerdown", this.handlePointerDown);
    element.removeEventListener("pointermove", this.handlePointerMove);
    element.removeEventListener("pointerup", this.handlePointerUp);
    element.removeEventListener("pointercancel", this.handlePointerUp);
    element.removeEventListener("pointerleave", this.handlePointerUp);
    element.removeEventListener("wheel", this.handleWheel);
    element.removeEventListener("dblclick", this.handleDoubleClick);
    this.pointers.clear();
  }

  private localPoint(event: PointerEvent | WheelEvent | MouseEvent): Vec2 {
    const rect = this.element.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1) return;
    const point = this.localPoint(event);
    this.pointers.set(event.pointerId, point);
    try {
      this.element.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is unavailable for synthetic or already-released pointers.
    }

    if (this.pointers.size === 1) {
      this.dragOrigin = point;
      this.lastPointer = point;
      this.dragging = false;
      this.callbacks.onInteractionStart?.();
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      if (a && b) {
        this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
        this.pinchMidpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.dragging = true;
      }
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;

    const point = this.localPoint(event);
    this.pointers.set(event.pointerId, point);

    if (this.pointers.size >= 2) {
      this.handlePinch();
      return;
    }

    if (!this.lastPointer || !this.dragOrigin) return;
    const totalDx = point.x - this.dragOrigin.x;
    const totalDy = point.y - this.dragOrigin.y;
    if (!this.dragging && Math.hypot(totalDx, totalDy) < DRAG_THRESHOLD) return;

    this.dragging = true;
    const dx = point.x - this.lastPointer.x;
    const dy = point.y - this.lastPointer.y;
    this.camera.panByScreen(dx, dy);
    this.lastPointer = point;
    this.callbacks.onChange("pan");
  };

  private handlePinch(): void {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;

    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (this.pinchDistance > 0 && distance > 0) {
      this.camera.zoomAt(distance / this.pinchDistance, midpoint);
    }
    this.camera.panByScreen(
      midpoint.x - this.pinchMidpoint.x,
      midpoint.y - this.pinchMidpoint.y,
    );
    this.pinchDistance = distance;
    this.pinchMidpoint = midpoint;
    this.callbacks.onChange("pinch");
  }

  private handlePointerUp = (event: PointerEvent): void => {
    const point = this.pointers.get(event.pointerId) ?? this.localPoint(event);
    this.pointers.delete(event.pointerId);
    try {
      this.element.releasePointerCapture?.(event.pointerId);
    } catch {
      // See setPointerCapture: failing to release is harmless here.
    }

    if (this.pointers.size === 0) {
      if (!this.dragging && event.button === 0) {
        this.callbacks.onTap(point);
      }
      this.dragOrigin = null;
      this.lastPointer = null;
      this.dragging = false;
      this.pinchDistance = 0;
    } else if (this.pointers.size === 1) {
      const remaining = [...this.pointers.values()][0];
      if (remaining) {
        this.lastPointer = { ...remaining };
        this.dragOrigin = { ...remaining };
      }
    }
  };

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.callbacks.onInteractionStart?.();
    const point = this.localPoint(event);
    const unit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.camera.height : 1;
    const delta = event.deltaY * unit;
    const factor = Math.exp(-delta * 0.0014);
    this.camera.zoomAt(factor, point);
    this.callbacks.onChange("wheel");
  };

  private handleDoubleClick = (event: MouseEvent): void => {
    event.preventDefault();
    this.callbacks.onDoubleTap(this.localPoint(event));
  };
}
