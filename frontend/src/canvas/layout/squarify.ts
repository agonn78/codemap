import type { Rect } from "../../types";
import { compareText } from "./compare";

export interface WeightedItem<T> {
  readonly key: string;
  readonly value: number;
  readonly data: T;
}

export interface SquarifiedItem<T> {
  readonly data: T;
  readonly rect: Rect;
}

interface MutableRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RowState {
  readonly items: WeightedItem<unknown>[];
  area: number;
  max: number;
  min: number;
}

function worstRatio(area: number, max: number, min: number, side: number): number {
  if (area <= 0 || min <= 0 || side <= 0) return Number.POSITIVE_INFINITY;
  const areaSquared = area * area;
  const sideSquared = side * side;
  return Math.max(
    (sideSquared * max) / areaSquared,
    areaSquared / (sideSquared * min),
  );
}

function addRowItem<T>(row: RowState, item: WeightedItem<T>): void {
  row.items.push(item as WeightedItem<unknown>);
  row.area += item.value;
  row.max = Math.max(row.max, item.value);
  row.min = Math.min(row.min, item.value);
}

function placeRow<T>(
  row: RowState,
  free: MutableRect,
  out: SquarifiedItem<T>[],
): void {
  const rowItems = row.items as WeightedItem<T>[];
  if (row.area <= 0) return;

  if (free.width >= free.height) {
    const rowWidth = Math.min(free.width, row.area / Math.max(free.height, 0.0001));
    let y = free.y;
    for (const item of rowItems) {
      const height = rowWidth > 0 ? (item.value / row.area) * free.height : 0;
      out.push({
        data: item.data,
        rect: { x: free.x, y, width: rowWidth, height },
      });
      y += height;
    }
    free.x += rowWidth;
    free.width = Math.max(0, free.width - rowWidth);
  } else {
    const rowHeight = Math.min(free.height, row.area / Math.max(free.width, 0.0001));
    let x = free.x;
    for (const item of rowItems) {
      const width = rowHeight > 0 ? (item.value / row.area) * free.width : 0;
      out.push({
        data: item.data,
        rect: { x, y: free.y, width, height: rowHeight },
      });
      x += width;
    }
    free.y += rowHeight;
    free.height = Math.max(0, free.height - rowHeight);
  }
}

/**
 * Squarified treemap (Bruls, Huizing, van Wijk). It fills a rectangle with
 * non-overlapping child rectangles whose areas are proportional to their weight.
 */
export function squarify<T>(
  rect: Rect,
  items: readonly WeightedItem<T>[],
): SquarifiedItem<T>[] {
  if (rect.width <= 0 || rect.height <= 0) return [];

  const positive = items
    .filter((item) => Number.isFinite(item.value) && item.value > 0)
    .sort((a, b) => b.value - a.value || compareText(a.key, b.key));
  if (positive.length === 0) return [];

  // Weights only encode relative proportions. Rescale them so their sum matches
  // the rectangle area; otherwise squarify would leave unused space.
  const total = positive.reduce((sum, item) => sum + item.value, 0);
  const scale = (rect.width * rect.height) / total;
  const sorted: WeightedItem<T>[] = positive.map((item) => ({
    key: item.key,
    value: item.value * scale,
    data: item.data,
  }));

  if (sorted.length === 1) {
    const only = sorted[0];
    return only ? [{ data: only.data, rect: { ...rect } }] : [];
  }

  const out: SquarifiedItem<T>[] = [];
  const free: MutableRect = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  let row: RowState = { items: [], area: 0, max: 0, min: Number.POSITIVE_INFINITY };
  let index = 0;

  while (index < sorted.length) {
    const item = sorted[index];
    if (!item) break;
    const side = Math.min(free.width, free.height);
    const currentWorst =
      row.items.length > 0
        ? worstRatio(row.area, row.max, row.min, side)
        : Number.POSITIVE_INFINITY;
    const nextMax = Math.max(row.max, item.value);
    const nextMin = Math.min(row.min, item.value);
    const nextWorst = worstRatio(row.area + item.value, nextMax, nextMin, side);

    if (row.items.length === 0 || nextWorst <= currentWorst) {
      addRowItem(row, item);
      index += 1;
    } else {
      placeRow(row, free, out);
      row = { items: [], area: 0, max: 0, min: Number.POSITIVE_INFINITY };
    }
  }

  if (row.items.length > 0) placeRow(row, free, out);
  return out;
}
