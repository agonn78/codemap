export type FileKind =
  | "typescript"
  | "javascript"
  | "go"
  | "python"
  | "php"
  | "csharp"
  | "java"
  | "rust"
  | "c"
  | "cpp"
  | "json"
  | "yaml"
  | "markdown"
  | "sql"
  | "powershell"
  | "css"
  | "html"
  | "terraform"
  | "shell"
  | "other";

export interface FileNode {
  readonly id: string;
  readonly type: "file";
  readonly name: string;
  readonly path: string;
  readonly parentId: string;
  readonly extension: string;
  readonly kind: FileKind;
  readonly language: string;
  readonly size: number;
  readonly modifiedAt?: string;
  readonly lineCount?: number | null;
  readonly binary?: boolean;
}

export interface FolderStats {
  readonly folders: number;
  readonly files: number;
  readonly totalBytes: number;
}

export interface FolderNode {
  readonly id: string;
  readonly type: "folder";
  readonly name: string;
  readonly path: string;
  readonly parentId: string | null;
  readonly depth: number;
  readonly childFolderIds: readonly string[];
  readonly childFileIds: readonly string[];
  readonly stats: FolderStats;
  readonly modifiedAt?: string;
}

export type CodeMapNode = FolderNode | FileNode;

export interface DatasetStats {
  readonly folders: number;
  readonly files: number;
  readonly totalBytes: number;
  readonly maxDepth: number;
}

export type DatasetSource = "demo" | "project";

export interface CodeMapDataset {
  readonly projectName: string;
  readonly rootId: string;
  readonly seed: number | null;
  readonly folders: readonly FolderNode[];
  readonly files: readonly FileNode[];
  readonly byId: ReadonlyMap<string, CodeMapNode>;
  readonly stats: DatasetStats;
  readonly source?: DatasetSource;
  readonly projectId?: string;
  readonly revision?: number;
  readonly warnings?: readonly string[];
  readonly scanMs?: number;
  readonly truncated?: boolean;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
