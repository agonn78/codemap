import type { PageNode, ProjectSummary, TreePage } from "../../types";

export type TreePageFetcher = (offset: number, limit: number) => Promise<TreePage>;

export interface TreeLoadOptions {
  readonly pageSize?: number;
  readonly concurrency?: number;
  readonly onProgress?: (loaded: number, total: number) => void;
  readonly isCancelled?: () => boolean;
}

export interface TreeLoadResult {
  readonly nodes: readonly PageNode[];
  readonly project: ProjectSummary;
  readonly total: number;
}

/**
 * Loads every tree page with a small worker pool. Pages are fetched out of
 * order but assembled in their original order. The backend takes a read lock
 * per page, so four loopback requests are both safe and significantly faster
 * than a long sequential chain on large repositories.
 */
export async function loadTreePages(
  fetchPage: TreePageFetcher,
  options: TreeLoadOptions = {},
): Promise<TreeLoadResult | null> {
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? 2_000));
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 4));
  const cancelled = options.isCancelled ?? (() => false);

  const first = await fetchPage(0, pageSize);
  if (cancelled()) return null;
  const pages: (readonly PageNode[])[] = [first.nodes];
  let total = Math.max(first.total, first.nodes.length);
  let project = first.project;
  let loaded = first.nodes.length;
  options.onProgress?.(Math.min(loaded, total), total);

  const offsets: number[] = [];
  for (let offset = first.offset + first.nodes.length; offset < total; offset += pageSize) {
    offsets.push(offset);
  }

  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      if (cancelled()) return;
      const index = cursor;
      cursor += 1;
      const offset = offsets[index];
      if (offset === undefined) return;
      const page = await fetchPage(offset, pageSize);
      if (cancelled()) return;
      pages[index + 1] = page.nodes;
      loaded += page.nodes.length;
      total = Math.max(total, page.total);
      if (page.project.revision >= project.revision) project = page.project;
      options.onProgress?.(Math.min(loaded, total), total);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, offsets.length) }, () => worker()),
  );
  if (cancelled()) return null;

  const nodes: PageNode[] = [];
  for (const page of pages) {
    if (page) nodes.push(...page);
  }
  return { nodes, project, total };
}
