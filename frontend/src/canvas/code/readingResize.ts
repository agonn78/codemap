export type ResizeHandle = "nw" | "ne" | "sw" | "se";

export interface ResizeRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ResizeBounds {
  readonly width: number;
  readonly height: number;
}

const MIN_WIDTH = 280;
const MIN_HEIGHT = 200;

/** Computes a resized floating card rectangle, clamped to its container. */
export function resizeReadingRect(
  start: ResizeRect,
  dx: number,
  dy: number,
  handle: ResizeHandle,
  bounds: ResizeBounds,
): ResizeRect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;

  if (handle.includes("e")) {
    right = Math.min(bounds.width, Math.max(left + MIN_WIDTH, right + dx));
  }
  if (handle.includes("w")) {
    left = Math.max(0, Math.min(right - MIN_WIDTH, left + dx));
  }
  if (handle.includes("s")) {
    bottom = Math.min(bounds.height, Math.max(top + MIN_HEIGHT, bottom + dy));
  }
  if (handle.includes("n")) {
    top = Math.max(0, Math.min(bottom - MIN_HEIGHT, top + dy));
  }

  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

export function snapReadingRect(
  rect: ResizeRect,
  bounds: ResizeBounds,
  snap = 14,
): ResizeRect {
  let x = rect.x;
  let y = rect.y;
  if (x <= snap) x = 0;
  else if (bounds.width - (x + rect.width) <= snap) x = Math.max(0, bounds.width - rect.width);
  if (y <= snap) y = 0;
  else if (bounds.height - (y + rect.height) <= snap) y = Math.max(0, bounds.height - rect.height);
  return { x, y, width: rect.width, height: rect.height };
}

export function clampReadingRect(rect: ResizeRect, bounds: ResizeBounds): ResizeRect {
  const width = Math.min(Math.max(MIN_WIDTH, rect.width), Math.max(MIN_WIDTH, bounds.width));
  const height = Math.min(Math.max(MIN_HEIGHT, rect.height), Math.max(MIN_HEIGHT, bounds.height));
  return {
    x: Math.min(Math.max(0, rect.x), Math.max(0, bounds.width - width)),
    y: Math.min(Math.max(0, rect.y), Math.max(0, bounds.height - height)),
    width,
    height,
  };
}