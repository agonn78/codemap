import type { Vec2 } from "../../types";
import type { Camera } from "./Camera";
import { DEFAULT_PAN_SPEED, panDelta, sanitizePanSpeed } from "./panSpeed";
import { DEFAULT_SCROLL_MODE, sanitizeScrollMode, type ScrollMode } from "./scrollMode";
import {
  DEFAULT_ZOOM_SPEED,
  pinchZoomFactor,
  sanitizeZoomSpeed,
  wheelZoomFactor,
} from "./zoomSpeed";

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
  private zoomSpeed = DEFAULT_ZOOM_SPEED;
  private panSpeed = DEFAULT_PAN_SPEED;
  private scrollMode: ScrollMode = DEFAULT_SCROLL_MODE;
  private lastGestureScale = 0;
  private dragRect: DOMRect | null = null;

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
    element.addEventListener("gesturestart", this.handleGestureStart as EventListener, {
      passive: false,
    });
    element.addEventListener("gesturechange", this.handleGestureChange as EventListener, {
      passive: false,
    });
    element.addEventListener("gestureend", this.handleGestureEnd as EventListener, {
      passive: false,
    });
  }

  setZoomSpeed(speed: number): void {
    this.zoomSpeed = sanitizeZoomSpeed(speed);
  }

  setPanSpeed(speed: number): void {
    this.panSpeed = sanitizePanSpeed(speed);
  }

  setScrollMode(mode: ScrollMode): void {
    this.scrollMode = sanitizeScrollMode(mode);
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
    element.removeEventListener("gesturestart", this.handleGestureStart as EventListener);
    element.removeEventListener("gesturechange", this.handleGestureChange as EventListener);
    element.removeEventListener("gestureend", this.handleGestureEnd as EventListener);
    this.pointers.clear();
  }

  private localPoint(event: PointerEvent | WheelEvent | MouseEvent): Vec2 {
    // Real pointer/wheel events already carry coordinates relative to the
    // target. Using them avoids a forced layout on every input event while the
    // DOM code overlay is being transformed each frame.
    if (event.isTrusted && event.target === this.element) {
      return { x: event.offsetX, y: event.offsetY };
    }
    // The canvas does not move during a single drag: measure once on
    // pointerdown instead of forcing a layout on every pointermove.
    const rect = this.dragRect ?? this.element.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1) return;
    if (this.pointers.size === 0) this.dragRect = this.element.getBoundingClientRect();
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
    const pan = panDelta(dx, dy, this.panSpeed);
    this.camera.panByScreen(pan.x, pan.y);
    this.lastPointer = point;
    this.callbacks.onChange("pan");
  };

  private handlePinch(): void {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;

    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (this.pinchDistance > 0 && distance > 0) {
      this.camera.zoomAt(
        pinchZoomFactor(distance / this.pinchDistance, this.zoomSpeed),
        midpoint,
      );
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
      this.dragRect = null;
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

    // Chrome delivers a macOS trackpad pinch as ctrl+wheel.
    if (event.ctrlKey || event.metaKey) {
      const factor = wheelZoomFactor(event.deltaY * unit, this.zoomSpeed, true);
      this.camera.zoomAt(factor, point);
      this.callbacks.onChange("wheel");
      return;
    }

    if (this.scrollMode === "pan") {
      const dx = event.deltaX * unit;
      const dy = event.deltaY * unit;
      if (dx !== 0 || dy !== 0) {
        // Natural scrolling: finger movement moves the content with it.
        this.camera.panByScreen(-dx, -dy);
        this.callbacks.onChange("pan");
      }
      return;
    }

    const factor = wheelZoomFactor(event.deltaY * unit, this.zoomSpeed, false);
    this.camera.zoomAt(factor, point);
    this.callbacks.onChange("wheel");
  };

  private gesturePoint(event: Event): Vec2 {
    const gesture = event as Event & { clientX?: number; clientY?: number };
    const rect = this.element.getBoundingClientRect();
    return {
      x: (gesture.clientX ?? rect.left + rect.width / 2) - rect.left,
      y: (gesture.clientY ?? rect.top + rect.height / 2) - rect.top,
    };
  }

  private handleGestureStart = (event: Event): void => {
    event.preventDefault();
    this.callbacks.onInteractionStart?.();
    const gesture = event as Event & { scale?: number };
    this.lastGestureScale =
      typeof gesture.scale === "number" && gesture.scale > 0 ? gesture.scale : 1;
  };

  private handleGestureChange = (event: Event): void => {
    event.preventDefault();
    const gesture = event as Event & { scale?: number };
    const scale = typeof gesture.scale === "number" ? gesture.scale : 1;
    if (scale <= 0) return;
    if (this.lastGestureScale <= 0) {
      this.lastGestureScale = scale;
      return;
    }
    const ratio = scale / this.lastGestureScale;
    this.lastGestureScale = scale;
    this.camera.zoomAt(Math.pow(ratio, this.zoomSpeed), this.gesturePoint(event));
    this.callbacks.onChange("pinch");
  };

  private handleGestureEnd = (event: Event): void => {
    event.preventDefault();
    this.lastGestureScale = 0;
  };

  private handleDoubleClick = (event: MouseEvent): void => {
    event.preventDefault();
    this.callbacks.onDoubleTap(this.localPoint(event));
  };
}