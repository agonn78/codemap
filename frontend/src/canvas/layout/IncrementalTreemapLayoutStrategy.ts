import type {
  CodeMapDataset,
  CodeMapNode,
  FileNode,
  FolderNode,
} from "../../types/codemap";
import type {
  FileBox,
  FolderBox,
  LayoutBox,
  LayoutResult,
  LayoutStrategy,
  LayoutStrategyOptions,
} from "../../types/layout";
import { DEFAULT_TREEMAP_OPTIONS, TreemapLayoutStrategy } from "./TreemapLayoutStrategy";

interface LayoutCache {
  readonly dataset: CodeMapDataset;
  readonly layout: LayoutResult;
  readonly signatures: ReadonlyMap<string, string>;
  readonly projectKey: string;
}

const DEFAULT_MAX_REPACK_RATIO = 0.22;

/**
 * Stable incremental treemap.
 *
 * Unchanged folders keep their exact outer boxes. When a folder's direct
 * contents change, only that folder's descendants are re-tiled inside its
 * existing content rectangle. This preserves the global map and avoids
 * resizing every ancestor. Large structural churn falls back to a full layout.
 */
export class IncrementalTreemapLayoutStrategy implements LayoutStrategy {
  readonly name = "treemap-incremental-v1";
  private readonly fullStrategy: TreemapLayoutStrategy;
  private cache: LayoutCache | null = null;

  constructor(
    private readonly options: LayoutStrategyOptions = DEFAULT_TREEMAP_OPTIONS,
    private readonly maxRepackRatio = DEFAULT_MAX_REPACK_RATIO,
  ) {
    this.fullStrategy = new TreemapLayoutStrategy(options);
  }

  /** Releases the retained dataset/layout when the project changes. */
  reset(): void {
    this.cache = null;
  }

  compute(dataset: CodeMapDataset): LayoutResult {
    const startedAt = performance.now();
    const projectKey = [
      dataset.source ?? "demo",
      dataset.projectId ?? "",
      dataset.rootId,
      dataset.projectName,
      dataset.seed ?? "",
    ].join(":");
    const signatures = buildSignatures(dataset);

    if (!this.cache || this.cache.projectKey !== projectKey) {
      return this.computeFull(dataset, signatures, projectKey, startedAt);
    }

    const changed = findChangedFolders(this.cache, dataset, signatures);
    if (changed.size === 0) {
      const layout: LayoutResult = {
        ...this.cache.layout,
        strategy: this.name,
        mode: "incremental",
        changedFolderIds: [],
        durationMs: performance.now() - startedAt,
      };
      this.cache = { dataset, layout, signatures, projectKey };
      return layout;
    }

    if (changed.size > Math.max(2, dataset.folders.length * this.maxRepackRatio)) {
      return this.computeFull(dataset, signatures, projectKey, startedAt);
    }

    const topmost = topmostChangedFolders(changed, this.cache.dataset, dataset);
    if (topmost.length === 0) {
      return this.computeFull(dataset, signatures, projectKey, startedAt);
    }

    const boxes = new Map<string, LayoutBox>(this.cache.layout.boxes);
    for (const folderId of topmost) {
      if (!this.cache.layout.boxes.has(folderId)) {
        return this.computeFull(dataset, signatures, projectKey, startedAt);
      }
      removeOldDescendants(this.cache.dataset, folderId, boxes);
    }

    let maxDepth = 0;
    for (const folderId of topmost) {
      const folder = dataset.byId.get(folderId);
      const previous = this.cache.layout.boxes.get(folderId);
      if (!folder || folder.type !== "folder" || !previous || previous.kind !== "folder") {
        return this.computeFull(dataset, signatures, projectKey, startedAt);
      }
      const target = previous.content;
      if (!Number.isFinite(target.width) || !Number.isFinite(target.height) || target.width <= 1 || target.height <= 1) {
        return this.computeFull(dataset, signatures, projectKey, startedAt);
      }
      const subtree = buildSubtreeDataset(dataset, folder);
      const localStrategy = new TreemapLayoutStrategy({
        ...this.options,
        rootPadding: 0,
        aspectRatio: target.width / target.height,
      });
      const local = localStrategy.compute(subtree);
      const scaleX = target.width / Math.max(0.001, local.bounds.width);
      const scaleY = target.height / Math.max(0.001, local.bounds.height);

      for (const localFolder of local.folders) {
        if (localFolder.isRoot) continue;
        const mapped: FolderBox = {
          ...localFolder,
          x: target.x + (localFolder.x - local.bounds.x) * scaleX,
          y: target.y + (localFolder.y - local.bounds.y) * scaleY,
          width: localFolder.width * scaleX,
          height: localFolder.height * scaleY,
          depth: localFolder.depth + folder.depth,
          headerHeight: localFolder.headerHeight * scaleY,
          content: {
            x: target.x + (localFolder.content.x - local.bounds.x) * scaleX,
            y: target.y + (localFolder.content.y - local.bounds.y) * scaleY,
            width: localFolder.content.width * scaleX,
            height: localFolder.content.height * scaleY,
          },
          isRoot: false,
        };
        boxes.set(mapped.id, mapped);
        maxDepth = Math.max(maxDepth, mapped.depth);
      }
      for (const localFile of local.files) {
        const mapped: FileBox = {
          ...localFile,
          x: target.x + (localFile.x - local.bounds.x) * scaleX,
          y: target.y + (localFile.y - local.bounds.y) * scaleY,
          width: localFile.width * scaleX,
          height: localFile.height * scaleY,
        };
        boxes.set(mapped.id, mapped);
      }
    }

    const rootBox = this.cache.layout.rootBox;
    const folders: FolderBox[] = [];
    for (const folderNode of dataset.folders) {
      const box = boxes.get(folderNode.id);
      if (box?.kind === "folder") {
        folders.push(box);
        maxDepth = Math.max(maxDepth, box.depth);
      }
    }
    const files: FileBox[] = [];
    for (const fileNode of dataset.files) {
      const box = boxes.get(fileNode.id);
      if (box?.kind === "file") files.push(box);
    }

    const layout: LayoutResult = {
      strategy: this.name,
      mode: "incremental",
      changedFolderIds: topmost,
      boxes,
      folders,
      files,
      rootBox,
      bounds: this.cache.layout.bounds,
      maxDepth,
      durationMs: performance.now() - startedAt,
    };
    this.cache = { dataset, layout, signatures, projectKey };
    return layout;
  }

  private computeFull(
    dataset: CodeMapDataset,
    signatures: ReadonlyMap<string, string>,
    projectKey: string,
    startedAt: number,
  ): LayoutResult {
    const full = this.fullStrategy.compute(dataset);
    const layout: LayoutResult = {
      ...full,
      strategy: this.name,
      mode: "full",
      changedFolderIds: [],
      durationMs: performance.now() - startedAt,
    };
    this.cache = { dataset, layout, signatures, projectKey };
    return layout;
  }
}

function folderSignature(folder: FolderNode): string {
  return folder.childFolderIds.join(",") + "|" + folder.childFileIds.join(",");
}

function buildSignatures(dataset: CodeMapDataset): Map<string, string> {
  const signatures = new Map<string, string>();
  for (const folder of dataset.folders) signatures.set(folder.id, folderSignature(folder));
  return signatures;
}

function findChangedFolders(
  previous: LayoutCache,
  dataset: CodeMapDataset,
  signatures: ReadonlyMap<string, string>,
): Set<string> {
  const changed = new Set<string>();
  const currentFolders = new Map(dataset.folders.map((folder) => [folder.id, folder]));
  for (const folder of dataset.folders) {
    if (previous.signatures.get(folder.id) !== signatures.get(folder.id)) {
      changed.add(folder.id);
    }
  }
  for (const folder of previous.dataset.folders) {
    if (!currentFolders.has(folder.id)) {
      const parentId = folder.parentId;
      if (parentId) changed.add(parentId);
    }
  }
  return changed;
}

function topmostChangedFolders(
  changed: ReadonlySet<string>,
  previousDataset: CodeMapDataset,
  dataset: CodeMapDataset,
): string[] {
  const result: string[] = [];
  for (const folderId of changed) {
    let parentId: string | null =
      currentParent(dataset, folderId) ?? currentParent(previousDataset, folderId);
    let hasChangedAncestor = false;
    const guard = new Set<string>();
    while (parentId && !guard.has(parentId)) {
      guard.add(parentId);
      if (changed.has(parentId)) {
        hasChangedAncestor = true;
        break;
      }
      parentId =
        currentParent(dataset, parentId) ?? currentParent(previousDataset, parentId);
    }
    if (!hasChangedAncestor) result.push(folderId);
  }
  return result;
}

function currentParent(dataset: CodeMapDataset, folderId: string): string | null {
  const node = dataset.byId.get(folderId);
  return node && node.type === "folder" ? node.parentId : null;
}

function removeOldDescendants(
  dataset: CodeMapDataset,
  folderId: string,
  boxes: Map<string, LayoutBox>,
): void {
  const folder = dataset.byId.get(folderId);
  if (!folder || folder.type !== "folder") return;
  for (const childFolderId of folder.childFolderIds) {
    const child = dataset.byId.get(childFolderId);
    if (child?.type === "folder") {
      removeSubtree(dataset, child, boxes);
    }
  }
  for (const fileId of folder.childFileIds) boxes.delete(fileId);
}

function removeSubtree(dataset: CodeMapDataset, folder: FolderNode, boxes: Map<string, LayoutBox>): void {
  boxes.delete(folder.id);
  removeOldDescendants(dataset, folder.id, boxes);
}

function buildSubtreeDataset(dataset: CodeMapDataset, root: FolderNode): CodeMapDataset {
  const folders: FolderNode[] = [];
  const files: FileNode[] = [];
  const byId = new Map<string, CodeMapNode>();

  const visit = (folder: FolderNode): void => {
    const copied: FolderNode = {
      ...folder,
      parentId: folder.id === root.id ? null : folder.parentId,
      depth: folder.depth - root.depth,
    };
    folders.push(copied);
    byId.set(copied.id, copied);
    for (const fileId of folder.childFileIds) {
      const file = dataset.byId.get(fileId);
      if (file?.type === "file") {
        files.push(file);
        byId.set(file.id, file);
      }
    }
    for (const folderId of folder.childFolderIds) {
      const child = dataset.byId.get(folderId);
      if (child?.type === "folder") visit(child);
    }
  };

  visit(root);
  return {
    projectName: dataset.projectName,
    rootId: root.id,
    seed: dataset.seed,
    folders,
    files,
    byId,
    stats: {
      folders: folders.length,
      files: files.length,
      totalBytes: files.reduce((sum, file) => sum + file.size, 0),
      maxDepth: folders.reduce((max, folder) => Math.max(max, folder.depth), 0),
    },
    source: dataset.source,
    projectId: dataset.projectId,
    revision: dataset.revision,
  };
}
