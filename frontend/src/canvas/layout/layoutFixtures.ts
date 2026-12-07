import type {
  CodeMapDataset,
  FileKind,
  FileNode,
  FolderNode,
} from "../../types";

export interface SyntheticFile {
  readonly name: string;
  readonly kind?: FileKind;
  readonly size?: number;
}

export interface SyntheticFolder {
  readonly name: string;
  readonly files?: readonly SyntheticFile[];
  readonly folders?: readonly SyntheticFolder[];
}

const KIND_EXTENSION: Record<FileKind, string> = {
  typescript: ".ts",
  javascript: ".js",
  go: ".go",
  python: ".py",
  php: ".php",
  csharp: ".cs",
  java: ".java",
  rust: ".rs",
  c: ".c",
  cpp: ".cpp",
  json: ".json",
  yaml: ".yaml",
  markdown: ".md",
  sql: ".sql",
  powershell: ".ps1",
  css: ".css",
  html: ".html",
  terraform: ".tf",
  shell: ".sh",
  other: ".bin",
};

const KIND_LANGUAGE: Record<FileKind, string> = {
  typescript: "TypeScript",
  javascript: "JavaScript",
  go: "Go",
  python: "Python",
  php: "PHP",
  csharp: "C#",
  java: "Java",
  rust: "Rust",
  c: "C",
  cpp: "C++",
  json: "JSON",
  yaml: "YAML",
  markdown: "Markdown",
  sql: "SQL",
  powershell: "PowerShell",
  css: "CSS",
  html: "HTML",
  terraform: "Terraform",
  shell: "Shell",
  other: "Autre",
};

export function buildSyntheticDataset(spec: SyntheticFolder): CodeMapDataset {
  const folders: FolderNode[] = [];
  const files: FileNode[] = [];
  let folderCounter = 0;
  let fileCounter = 0;

  const walk = (
    node: SyntheticFolder,
    parentId: string | null,
    parentPath: string,
    depth: number,
  ): { id: string; files: number; bytes: number; folders: number } => {
    const id = "d" + folderCounter;
    folderCounter += 1;
    const path = parentPath ? parentPath + "/" + node.name : node.name;
    const childFolderIds: string[] = [];
    const childFileIds: string[] = [];
    let totalFiles = 0;
    let totalBytes = 0;
    let totalFolders = 0;

    for (const child of node.files ?? []) {
      const fileId = "f" + fileCounter;
      fileCounter += 1;
      const kind = child.kind ?? "typescript";
      const size = child.size ?? 1_000;
      files.push({
        id: fileId,
        type: "file",
        name: child.name,
        path: path + "/" + child.name,
        parentId: id,
        extension: KIND_EXTENSION[kind],
        kind,
        language: KIND_LANGUAGE[kind],
        size,
      });
      childFileIds.push(fileId);
      totalFiles += 1;
      totalBytes += size;
    }

    for (const child of node.folders ?? []) {
      const childStats = walk(child, id, path, depth + 1);
      childFolderIds.push(childStats.id);
      totalFiles += childStats.files;
      totalBytes += childStats.bytes;
      totalFolders += 1 + childStats.folders;
    }

    folders.push({
      id,
      type: "folder",
      name: node.name,
      path,
      parentId,
      depth,
      childFolderIds,
      childFileIds,
      stats: { folders: totalFolders, files: totalFiles, totalBytes },
    });
    return { id, files: totalFiles, bytes: totalBytes, folders: totalFolders };
  };

  const rootStats = walk(spec, null, "", 0);
  const byId = new Map<string, FolderNode | FileNode>();
  for (const folder of folders) byId.set(folder.id, folder);
  for (const file of files) byId.set(file.id, file);

  let maxDepth = 0;
  for (const folder of folders) maxDepth = Math.max(maxDepth, folder.depth);

  return {
    projectName: spec.name,
    rootId: rootStats.id,
    seed: 1,
    folders,
    files,
    byId,
    stats: {
      folders: folders.length,
      files: files.length,
      totalBytes: rootStats.bytes,
      maxDepth,
    },
  };
}
