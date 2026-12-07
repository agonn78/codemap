import type { CodeMapDataset, CodeMapNode } from "../../types";

export interface NavCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface NavEntry {
  readonly camera: NavCamera;
  readonly selectionId: string | null;
  readonly activatedId?: string | null;
  readonly line?: number | null;
}

export interface BreadcrumbItem {
  readonly id: string;
  readonly name: string;
  readonly kind: "folder" | "file";
}

/**
 * Bounded camera/selection history. Pushing after going back discards the
 * forward branch, like a browser. Duplicate consecutive entries are ignored.
 */
export class NavigationHistory {
  private entries: NavEntry[] = [];
  private index = -1;

  constructor(private readonly maxEntries = 80) {}

  get canBack(): boolean {
    return this.index > 0;
  }

  get canForward(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1;
  }

  get size(): number {
    return this.entries.length;
  }

  current(): NavEntry | null {
    return this.entries[this.index] ?? null;
  }

  reset(entry?: NavEntry): void {
    this.entries = entry ? [entry] : [];
    this.index = entry ? 0 : -1;
  }

  push(entry: NavEntry): void {
    const current = this.current();
    if (current && sameEntry(current, entry)) return;
    if (this.index < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.index + 1);
    }
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
    this.index = this.entries.length - 1;
  }

  back(): NavEntry | null {
    if (!this.canBack) return null;
    this.index -= 1;
    return this.current();
  }

  forward(): NavEntry | null {
    if (!this.canForward) return null;
    this.index += 1;
    return this.current();
  }
}

function sameEntry(a: NavEntry, b: NavEntry): boolean {
  return (
    a.selectionId === b.selectionId &&
    (a.activatedId ?? null) === (b.activatedId ?? null) &&
    (a.line ?? null) === (b.line ?? null) &&
    Math.abs(a.camera.x - b.camera.x) < 0.5 &&
    Math.abs(a.camera.y - b.camera.y) < 0.5 &&
    Math.abs(a.camera.zoom - b.camera.zoom) < 1e-4
  );
}

/** Root → selected node chain, limited to `max` items (root + tail). */
export function buildBreadcrumb(
  dataset: CodeMapDataset | null,
  selectedId: string | null,
  max = 6,
): BreadcrumbItem[] {
  if (!dataset) return [];
  const chain: BreadcrumbItem[] = [];
  let node: CodeMapNode | undefined = selectedId
    ? dataset.byId.get(selectedId)
    : dataset.byId.get(dataset.rootId);
  let guard = 0;
  while (node && guard++ < 64) {
    chain.push({
      id: node.id,
      name: node.type === "folder" && node.id === dataset.rootId ? dataset.projectName : node.name,
      kind: node.type,
    });
    if (!node.parentId) break;
    node = dataset.byId.get(node.parentId);
  }
  chain.reverse();
  if (chain.length <= max) return chain;
  if (max <= 1) return [chain[0]!];
  if (max === 2) return [chain[0]!, chain[chain.length - 1]!];
  return [chain[0]!, { id: "", name: "…", kind: "folder" }, ...chain.slice(-(max - 2))];
}