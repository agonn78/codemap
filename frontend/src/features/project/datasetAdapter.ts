import type {
  CodeMapDataset,
  FileKind,
  FileNode,
  FolderNode,
  FolderStats,
} from "../../types";
import type { PageFileNode, PageFolderNode, PageNode, ProjectSummary } from "../../types";

export function buildProjectDataset(
  nodes: readonly PageNode[],
  project: ProjectSummary,
): CodeMapDataset {
  const folders: FolderNode[] = [];
  const files: FileNode[] = [];
  const folderChildren = new Map<string, { folders: string[]; files: string[] }>();
  const byId = new Map<string, FolderNode | FileNode>();

  for (const node of nodes) {
    const parentId = node.parentId ?? "";
    const bucket = folderChildren.get(parentId) ?? { folders: [], files: [] };
    if (node.type === "folder") {
      folders.push(toFolder(node));
      bucket.folders.push(node.id);
    } else {
      files.push(toFile(node));
      bucket.files.push(node.id);
    }
    folderChildren.set(parentId, bucket);
  }

  for (const folder of folders) byId.set(folder.id, folder);
  for (const file of files) byId.set(file.id, file);

  const sortedFolders = folders.map((folder) => {
    const bucket = folderChildren.get(folder.id) ?? { folders: [], files: [] };
    return {
      ...folder,
      childFolderIds: sortIds(bucket.folders, byId),
      childFileIds: sortIds(bucket.files, byId),
    };
  });
  const root = sortedFolders.find((folder) => folder.path === "" || folder.parentId === null);
  if (!root) {
    throw new Error("Arbre projet invalide : racine introuvable.");
  }
  byId.clear();
  for (const folder of sortedFolders) byId.set(folder.id, folder);
  for (const file of files) byId.set(file.id, file);

  return {
    projectName: project.name,
    rootId: root.id,
    seed: null,
    folders: sortedFolders,
    files,
    byId,
    stats: {
      folders: project.folders,
      files: project.files,
      totalBytes: project.totalBytes,
      maxDepth: project.maxDepth,
    },
    source: "project",
    projectId: project.id,
    revision: project.revision,
    warnings: project.warnings ?? [],
    scanMs: project.scanMs,
    truncated: project.truncated,
  };
}

export function mergeFileUpdates(
  dataset: CodeMapDataset,
  updates: readonly PageFileNode[],
  revision: number,
): CodeMapDataset {
  if (updates.length === 0) return dataset;
  const updateById = new Map(updates.map((node) => [node.id, node]));
  const files = dataset.files.map((file) => {
    const update = updateById.get(file.id);
    if (!update) return file;
    return {
      ...file,
      size: update.size,
      modifiedAt: update.modifiedAt,
    };
  });
  const folderById = new Map(dataset.folders.map((folder) => [folder.id, folder]));
  let totalBytes = 0;
  for (const file of files) totalBytes += file.size;

  for (const update of updates) {
    const existing = dataset.byId.get(update.id);
    if (!existing || existing.type !== "file") continue;
    let delta = update.size - existing.size;
    if (delta === 0) continue;
    let parentId = existing.parentId;
    while (parentId) {
      const folder = folderById.get(parentId);
      if (!folder) break;
      const stats: FolderStats = {
        ...folder.stats,
        totalBytes: folder.stats.totalBytes + delta,
      };
      folderById.set(parentId, { ...folder, stats });
      parentId = folder.parentId ?? "";
      delta = update.size - existing.size;
    }
  }

  const folders = dataset.folders.map((folder) => folderById.get(folder.id) ?? folder);
  const byId = new Map<string, FolderNode | FileNode>();
  for (const folder of folders) byId.set(folder.id, folder);
  for (const file of files) byId.set(file.id, file);

  return {
    ...dataset,
    folders,
    files,
    byId,
    revision,
    stats: { ...dataset.stats, totalBytes },
  };
}

function toFolder(node: PageFolderNode): FolderNode {
  return {
    id: node.id,
    type: "folder",
    name: node.name,
    path: node.path,
    parentId: node.parentId ?? null,
    depth: node.depth,
    childFolderIds: [],
    childFileIds: [],
    stats: node.stats,
    modifiedAt: node.modifiedAt,
  };
}

function toFile(node: PageFileNode): FileNode {
  return {
    id: node.id,
    type: "file",
    name: node.name,
    path: node.path,
    parentId: node.parentId ?? "",
    extension: node.extension,
    kind: node.kind as FileKind,
    language: node.language,
    size: Number.isFinite(node.size) && node.size >= 0 ? node.size : 0,
    modifiedAt: node.modifiedAt,
    lineCount: node.lineCount ?? null,
  };
}

function sortIds(ids: readonly string[], byId: ReadonlyMap<string, { name: string }>): string[] {
  return [...ids].sort((a, b) => {
    const left = byId.get(a)?.name ?? a;
    const right = byId.get(b)?.name ?? b;
    const lowerLeft = left.toLowerCase();
    const lowerRight = right.toLowerCase();
    if (lowerLeft !== lowerRight) return lowerLeft < lowerRight ? -1 : 1;
    return left < right ? -1 : 1;
  });
}
