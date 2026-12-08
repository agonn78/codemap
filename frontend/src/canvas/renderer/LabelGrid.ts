import type { Rect } from "../../types";

/**
 * Spatial hash used by label collision detection. Labels are small screen
 * rectangles, so a uniform grid replaces the previous O(n²) scan over every
 * already placed label.
 */
export class LabelGrid {
  private readonly cells = new Map<number, Rect[]>();
  private readonly cellSize: number;

  constructor(cellSize = 64) {
    this.cellSize = Math.max(16, cellSize);
  }

  reset(): void {
    this.cells.clear();
  }

  /**
   * Returns true and records the rectangle when it does not overlap an
   * existing label, including the requested padding.
   */
  claim(rect: Rect, padding = 2): boolean {
    const left = Math.floor((rect.x - padding) / this.cellSize);
    const right = Math.floor((rect.x + rect.width + padding) / this.cellSize);
    const top = Math.floor((rect.y - padding) / this.cellSize);
    const bottom = Math.floor((rect.y + rect.height + padding) / this.cellSize);

    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const bucket = this.cells.get(cellKey(column, row));
        if (!bucket) continue;
        for (const occupied of bucket) {
          if (
            rect.x < occupied.x + occupied.width + padding &&
            rect.x + rect.width + padding > occupied.x &&
            rect.y < occupied.y + occupied.height + padding &&
            rect.y + rect.height + padding > occupied.y
          ) {
            return false;
          }
        }
      }
    }

    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const bucketKey = cellKey(column, row);
        const bucket = this.cells.get(bucketKey);
        if (bucket) bucket.push(rect);
        else this.cells.set(bucketKey, [rect]);
      }
    }
    return true;
  }
}

function cellKey(column: number, row: number): number {
  // Screen-space label coordinates are small; the offset keeps negative cells
  // in a single numeric key without allocating strings every frame.
  return (column + 1_024) * 4_096 + (row + 1_024);
}
