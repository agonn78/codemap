import type { FileKind, FolderStats } from "./codemap";

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly root: string;
  readonly files: number;
  readonly folders: number;
  readonly totalBytes: number;
  readonly maxDepth: number;
  readonly exclusions: readonly string[];
  readonly truncated: boolean;
  readonly warnings?: readonly string[];
  readonly scanMs: number;
  readonly revision: number;
  readonly openedAt: string;
}

export interface ProjectRef {
  readonly id: string;
  readonly name: string;
  readonly root: string;
  readonly lastOpenedAt: string;
  readonly exclusions: readonly string[];
}

export interface ProjectsResponse {
  readonly active: ProjectSummary | null;
  readonly projects: readonly ProjectRef[];
}

export interface PageNodeBase {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly parentId?: string;
  readonly depth: number;
  readonly modifiedAt?: string;
}

export interface PageFolderNode extends PageNodeBase {
  readonly type: "folder";
  readonly stats: FolderStats;
}

export interface PageFileNode extends PageNodeBase {
  readonly type: "file";
  readonly extension: string;
  readonly kind: FileKind;
  readonly language: string;
  readonly size: number;
  readonly lineCount?: number | null;
}

export type PageNode = PageFolderNode | PageFileNode;

export interface TreePage {
  readonly project: ProjectSummary;
  readonly revision: number;
  readonly total: number;
  readonly offset: number;
  readonly limit: number;
  readonly nodes: readonly PageNode[];
}

export interface ContentResponse {
  readonly file: PageFileNode;
  readonly content: string;
  readonly encoding: string;
  readonly lineCount: number;
  readonly binary: boolean;
  readonly truncated: boolean;
  readonly offset: number;
  readonly bytesRead: number;
  readonly size: number;
  readonly nextOffset?: number;
  readonly message?: string;
}

export interface SearchResponse {
  readonly query: string;
  readonly ext: string;
  readonly total: number;
  readonly offset: number;
  readonly limit: number;
  readonly results: readonly PageNode[];
}

export interface PickResult {
  readonly token: string;
  readonly name: string;
  readonly path: string;
  readonly expiresAt: string;
}

export interface OpenProjectResponse {
  readonly project: ProjectSummary;
}

export interface ProjectExclusionsResponse {
  readonly project: ProjectSummary;
}

export interface ProjectLoadProgress {
  readonly phase: "scan" | "tree" | "refresh";
  readonly loaded: number;
  readonly total: number;
  readonly message: string;
}
