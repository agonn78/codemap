import type { FileBox, MapBox } from "../../types/layout";
import type { Rect } from "../../types/codemap";

interface Cell {
  readonly items: number[];
}

/**
 * Uniform grid over map boxes. Queries reuse an output array and a stamp array
 * to avoid per-frame allocations and duplicate visits.
 */
export class BoxSpatialIndex<T extends MapBox> {
  private readonly items: readonly T[];
  private readonly cellSize: number;
  private readonly minX: number;
  private readonly minY: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: Cell[];
  private readonly stamps: Int32Array;
  private stamp = 0;

  constructor(items: readonly T[], bounds: Rect, cellSize = 640) {
    this.items = items;
    this.cellSize = Math.max(64, cellSize);
    this.minX = bounds.x;
    this.minY = bounds.y;
    this.columns = Math.max(1, Math.ceil(bounds.width / this.cellSize));
    this.rows = Math.max(1, Math.ceil(bounds.height / this.cellSize));
    this.cells = Array.from({ length: this.columns * this.rows }, () => ({ items: [] }));
    this.stamps = new Int32Array(items.length);

    items.forEach((item, index) => {
      const left = this.column(Math.floor((item.x - this.minX) / this.cellSize));
      const right = this.column(Math.floor((item.x + item.width - this.minX) / this.cellSize));
      const top = this.row(Math.floor((item.y - this.minY) / this.cellSize));
      const bottom = this.row(Math.floor((item.y + item.height - this.minY) / this.cellSize));
      for (let row = top; row <= bottom; row += 1) {
        for (let column = left; column <= right; column += 1) {
          this.cellAt(column, row)?.items.push(index);
        }
      }
    });
  }

  query(rect: Rect, out: T[]): T[] {
    out.length = 0;
    if (this.items.length === 0) return out;

    this.stamp += 1;
    if (this.stamp > 2_000_000_000) {
      this.stamps.fill(0);
      this.stamp = 1;
    }

    const pad = 1;
    const left = this.column(Math.floor((rect.x - this.minX) / this.cellSize) - pad);
    const right = this.column(
      Math.floor((rect.x + rect.width - this.minX) / this.cellSize) + pad,
    );
    const top = this.row(Math.floor((rect.y - this.minY) / this.cellSize) - pad);
    const bottom = this.row(
      Math.floor((rect.y + rect.height - this.minY) / this.cellSize) + pad,
    );

    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const cell = this.cellAt(column, row);
        if (!cell) continue;
        for (const index of cell.items) {
          if (this.stamps[index] === this.stamp) continue;
          this.stamps[index] = this.stamp;
          const item = this.items[index];
          if (!item) continue;
          if (rectsIntersect(rect, item)) out.push(item);
        }
      }
    }

    return out;
  }

  private column(value: number): number {
    return Math.min(this.columns - 1, Math.max(0, value));
  }

  private row(value: number): number {
    return Math.min(this.rows - 1, Math.max(0, value));
  }

  private cellAt(column: number, row: number): Cell | undefined {
    return this.cells[row * this.columns + column];
  }
}

/** File-specific alias kept for the existing layout and hit-testing code. */
export class FileSpatialIndex extends BoxSpatialIndex<FileBox> {}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function rectContainsPoint(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
}
