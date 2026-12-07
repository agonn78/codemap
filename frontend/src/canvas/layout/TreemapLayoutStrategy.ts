import type {
  CodeMapDataset,
  FileKind,
  FileNode,
  FolderNode,
  Rect,
} from "../../types/codemap";
import type {
  FileBox,
  FolderBox,
  LayoutBox,
  LayoutResult,
  LayoutStrategy,
  LayoutStrategyOptions,
} from "../../types/layout";
import { compareText } from "./compare";
import { squarify, type WeightedItem } from "./squarify";

const KIND_ORDER: readonly FileKind[] = [
  "typescript",
  "javascript",
  "go",
  "python",
  "php",
  "csharp",
  "java",
  "rust",
  "c",
  "cpp",
  "json",
  "yaml",
  "markdown",
  "sql",
  "powershell",
  "css",
  "html",
  "terraform",
  "shell",
  "other",
];

const KIND_RANK = new Map(KIND_ORDER.map((kind, index) => [kind, index]));

export const DEFAULT_TREEMAP_OPTIONS: LayoutStrategyOptions = {
  fileGap: 6,
  folderGap: 10,
  folderPadding: 14,
  folderHeaderHeight: 34,
  rootPadding: 64,
  aspectRatio: 1.5,
};

const FILE_BASE_WEIGHT = 9_000;
const FOLDER_AREA_FACTOR = 1.18;
const FOLDER_FIXED_WEIGHT = 14_000;
const FOLDER_MIN_WEIGHT = 52_000;
const MIN_CONTENT_SIDE = 6;

interface WeightedFolder {
  readonly node: FolderNode;
  readonly weight: number;
}

interface WeightedFile {
  readonly node: FileNode;
  readonly weight: number;
}

function fileWeight(file: FileNode): number {
  const size = Number.isFinite(file.size) && file.size > 0 ? file.size : 1;
  const sizeFactor = Math.min(1.55, 0.82 + Math.log10(Math.max(1, size)) / 13);
  return FILE_BASE_WEIGHT * sizeFactor;
}

function compareFolders(a: WeightedFolder, b: WeightedFolder): number {
  return b.weight - a.weight || compareText(a.node.path, b.node.path);
}

function compareFiles(a: WeightedFile, b: WeightedFile): number {
  const rankA = KIND_RANK.get(a.node.kind) ?? KIND_ORDER.length;
  const rankB = KIND_RANK.get(b.node.kind) ?? KIND_ORDER.length;
  if (rankA !== rankB) return rankA - rankB;
  return b.weight - a.weight || compareText(a.node.path, b.node.path);
}

/**
 * Shrinks a tile to create the visual gutter, but never past 20% of either
 * dimension. Tiny treemap cells stay selectable instead of collapsing to zero.
 */
type MixedChild =
  | { readonly type: "folder"; readonly value: WeightedFolder }
  | { readonly type: "file"; readonly value: WeightedFile };

const MIN_SPLIT_REGION = 24;

function gutterRect(rect: Rect, maxInset: number): Rect {
  const inset = Math.max(0, Math.min(maxInset, rect.width * 0.2, rect.height * 0.2));
  return {
    x: rect.x + inset,
    y: rect.y + inset,
    width: Math.max(0.01, rect.width - inset * 2),
    height: Math.max(0.01, rect.height - inset * 2),
  };
}

/**
 * Compact hierarchical treemap. Folder weights include room for headers and
 * padding; descendants are laid out inside their parent's content rectangle.
 * All ordering is deterministic and locale independent.
 */
export class TreemapLayoutStrategy implements LayoutStrategy {
  readonly name = "treemap-v1";

  constructor(private readonly options: LayoutStrategyOptions = DEFAULT_TREEMAP_OPTIONS) {}

  compute(dataset: CodeMapDataset): LayoutResult {
    const startedAt = performance.now();
    const root = dataset.byId.get(dataset.rootId);
    if (!root || root.type !== "folder") {
      throw new Error("Le dataset ne contient pas de dossier racine valide.");
    }

    const folderById = new Map<string, FolderNode>();
    for (const folder of dataset.folders) folderById.set(folder.id, folder);

    const filesByFolder = new Map<string, FileNode[]>();
    for (const file of dataset.files) {
      const bucket = filesByFolder.get(file.parentId);
      if (bucket) bucket.push(file);
      else filesByFolder.set(file.parentId, [file]);
    }

    const weightByFolder = new Map<string, number>();
    const weightedFolders = new Map<string, WeightedFolder>();
    const weightedFiles = new Map<string, WeightedFile>();

    const measure = (folder: FolderNode): number => {
      const cached = weightByFolder.get(folder.id);
      if (cached !== undefined) return cached;

      let childrenWeight = 0;
      for (const folderId of folder.childFolderIds) {
        const child = folderById.get(folderId);
        if (!child) continue;
        childrenWeight += measure(child);
      }
      for (const file of filesByFolder.get(folder.id) ?? []) {
        const weight = fileWeight(file);
        weightedFiles.set(file.id, { node: file, weight });
        childrenWeight += weight;
      }

      const rawWeight = Number.isFinite(childrenWeight)
        ? childrenWeight * FOLDER_AREA_FACTOR + FOLDER_FIXED_WEIGHT
        : FOLDER_MIN_WEIGHT;
      const weight = Math.max(FOLDER_MIN_WEIGHT, rawWeight);
      weightByFolder.set(folder.id, weight);
      weightedFolders.set(folder.id, { node: folder, weight });
      return weight;
    };

    measure(root);

    const rootFiles = filesByFolder.get(root.id) ?? [];
    let rootContentWeight = 0;
    for (const folderId of root.childFolderIds) {
      rootContentWeight += weightByFolder.get(folderId) ?? 0;
    }
    for (const file of rootFiles) {
      const weight = weightedFiles.get(file.id)?.weight ?? fileWeight(file);
      rootContentWeight += weight;
    }
    rootContentWeight = Math.max(rootContentWeight, 1);

    const aspect = this.options.aspectRatio;
    const rootContentWidth = Math.sqrt(rootContentWeight * aspect);
    const rootContentHeight = rootContentWidth / aspect;
    const rootPadding = this.options.rootPadding;
    const rootBox: FolderBox = {
      id: root.id,
      kind: "folder",
      x: 0,
      y: 0,
      width: rootContentWidth + rootPadding * 2,
      height: rootContentHeight + rootPadding * 2,
      depth: 0,
      headerHeight: 0,
      content: {
        x: rootPadding,
        y: rootPadding,
        width: rootContentWidth,
        height: rootContentHeight,
      },
      isRoot: true,
    };

    const boxes = new Map<string, LayoutBox>();
    const folders: FolderBox[] = [rootBox];
    const files: FileBox[] = [];
    boxes.set(root.id, rootBox);
    let maxDepth = 0;

    const placeChildren = (
      folder: FolderNode,
      content: Rect,
      folderDepth: number,
    ): void => {
      if (content.width < MIN_CONTENT_SIDE || content.height < MIN_CONTENT_SIDE) return;

      const childFolders: WeightedFolder[] = [];
      for (const folderId of folder.childFolderIds) {
        const child = weightedFolders.get(folderId);
        if (child) childFolders.push(child);
      }
      childFolders.sort(compareFolders);

      const childFiles: WeightedFile[] = [];
      for (const fileId of folder.childFileIds) {
        const file = weightedFiles.get(fileId);
        if (file) childFiles.push(file);
      }
      childFiles.sort(compareFiles);

      const folderWeight = childFolders.reduce((sum, child) => sum + child.weight, 0);
      const fileWeightTotal = childFiles.reduce((sum, child) => sum + child.weight, 0);

      let combined = false;
      let folderRegion: Rect = content;
      let fileRegion: Rect = content;
      const gap = this.options.folderGap;

      if (folderWeight > 0 && fileWeightTotal > 0) {
        const ratio = folderWeight / (folderWeight + fileWeightTotal);
        if (content.width >= content.height) {
          const cut = content.x + content.width * ratio;
          folderRegion = {
            x: content.x,
            y: content.y,
            width: Math.max(0, cut - content.x - gap / 2),
            height: content.height,
          };
          fileRegion = {
            x: cut + gap / 2,
            y: content.y,
            width: Math.max(0, content.x + content.width - cut - gap / 2),
            height: content.height,
          };
        } else {
          const cut = content.y + content.height * ratio;
          folderRegion = {
            x: content.x,
            y: content.y,
            width: content.width,
            height: Math.max(0, cut - content.y - gap / 2),
          };
          fileRegion = {
            x: content.x,
            y: cut + gap / 2,
            width: content.width,
            height: Math.max(0, content.y + content.height - cut - gap / 2),
          };
        }
        combined =
          folderRegion.width < MIN_SPLIT_REGION ||
          folderRegion.height < MIN_SPLIT_REGION ||
          fileRegion.width < MIN_SPLIT_REGION ||
          fileRegion.height < MIN_SPLIT_REGION;
      }

      if (combined) {
        const items: WeightedItem<MixedChild>[] = [
          ...childFolders.map((child) => ({
            key: child.node.path,
            value: child.weight,
            data: { type: "folder" as const, value: child },
          })),
          ...childFiles.map((child) => ({
            key: child.node.path,
            value: child.weight,
            data: { type: "file" as const, value: child },
          })),
        ];
        const placed = squarify(content, items);
        for (const entry of placed) {
          if (entry.data.type === "folder") {
            this.placeFolder(
              entry.data.value.node,
              gutterRect(entry.rect, this.options.folderGap / 2),
              folderDepth + 1,
              boxes,
              folders,
              placeChildren,
              weightByFolder,
            );
          } else {
            this.placeFile(
              entry.data.value.node,
              gutterRect(entry.rect, this.options.fileGap / 2),
              boxes,
              files,
            );
          }
        }
      } else {
        if (folderWeight > 0) {
          const items: WeightedItem<WeightedFolder>[] = childFolders.map((child) => ({
            key: child.node.path,
            value: child.weight,
            data: child,
          }));
          const placed = squarify(folderRegion, items);
          for (const entry of placed) {
            this.placeFolder(
              entry.data.node,
              gutterRect(entry.rect, this.options.folderGap / 2),
              folderDepth + 1,
              boxes,
              folders,
              placeChildren,
              weightByFolder,
            );
          }
        }

        if (fileWeightTotal > 0) {
          const items: WeightedItem<WeightedFile>[] = childFiles.map((child) => ({
            key: child.node.path,
            value: child.weight,
            data: child,
          }));
          const placed = squarify(fileRegion, items);
          for (const entry of placed) {
            this.placeFile(
              entry.data.node,
              gutterRect(entry.rect, this.options.fileGap / 2),
              boxes,
              files,
            );
          }
        }
      }

      if (folderDepth > maxDepth) maxDepth = folderDepth;
    };

    placeChildren(root, rootBox.content, 0);

    return {
      strategy: this.name,
      boxes,
      folders,
      files,
      rootBox,
      bounds: {
        x: rootBox.x,
        y: rootBox.y,
        width: rootBox.width,
        height: rootBox.height,
      },
      maxDepth,
      durationMs: performance.now() - startedAt,
    };
  }

  private placeFile(
    node: FileNode,
    rect: Rect,
    boxes: Map<string, LayoutBox>,
    files: FileBox[],
  ): void {
    if (rect.width < 0.01 || rect.height < 0.01) return;
    const fileBox: FileBox = {
      id: node.id,
      kind: "file",
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    };
    boxes.set(fileBox.id, fileBox);
    files.push(fileBox);
  }

  private placeFolder(
    node: FolderNode,
    rect: Rect,
    depth: number,
    boxes: Map<string, LayoutBox>,
    folders: FolderBox[],
    placeChildren: (folder: FolderNode, content: Rect, folderDepth: number) => void,
    weightByFolder: ReadonlyMap<string, number>,
  ): void {
    if (rect.width < 0.01 || rect.height < 0.01) return;
    const minSide = Math.min(rect.width, rect.height);
    const headerHeight = Math.min(
      this.options.folderHeaderHeight,
      Math.max(16, minSide * 0.15),
    );
    const padding = Math.min(
      this.options.folderPadding,
      Math.max(4, minSide * 0.025),
    );
    const content: Rect = {
      x: rect.x + padding,
      y: rect.y + headerHeight + padding,
      width: Math.max(0, rect.width - padding * 2),
      height: Math.max(0, rect.height - headerHeight - padding * 2),
    };

    const box: FolderBox = {
      id: node.id,
      kind: "folder",
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      depth,
      headerHeight,
      content,
      isRoot: false,
    };
    boxes.set(box.id, box);
    folders.push(box);

    if (weightByFolder.has(node.id)) placeChildren(node, content, depth);
  }
}
