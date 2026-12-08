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

export interface IndexStatus {
  readonly projectId: string;
  readonly state: "idle" | "indexing" | "ready" | "cancelled" | "unavailable";
  readonly indexed: number;
  readonly total: number;
  readonly skipped: number;
  readonly bytes: number;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly current?: string;
  readonly error?: string;
  readonly truncated?: boolean;
}

export interface ContentSearchHit {
  readonly file: PageFileNode;
  readonly snippet: string;
  readonly line: number;
  readonly lineCount: number;
  readonly score: number;
}

export interface ContentSearchResponse {
  readonly query: string;
  readonly ext: string;
  readonly language: string;
  readonly folder: string;
  readonly regex: boolean;
  readonly total: number;
  readonly offset: number;
  readonly limit: number;
  readonly truncated: boolean;
  readonly index: IndexStatus;
  readonly results: readonly ContentSearchHit[];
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

export interface FileSymbol {
  readonly name: string;
  readonly kind: string;
  readonly language: string;
  readonly line: number;
  readonly endLine: number;
  readonly container?: string;
  readonly signature?: string;
  readonly method: "go-ast" | "lexical" | "indentation" | string;
  readonly confidence: number;
}

export interface FileSymbolsResponse {
  readonly fileId: string;
  readonly path: string;
  readonly language: string;
  readonly symbols: readonly FileSymbol[];
}

export interface SymbolHit {
  readonly fileId: string;
  readonly path: string;
  readonly language: string;
  readonly symbol: FileSymbol;
}

export interface Dependency {
  readonly fromFileId: string;
  readonly fromPath: string;
  readonly specifier: string;
  readonly kind: string;
  readonly line: number;
  readonly toFileId?: string;
  readonly toPath?: string;
  readonly targetKind: "file" | "package" | "external" | "unresolved";
  readonly external: boolean;
  readonly resolved: boolean;
  readonly reason?: string;
  readonly confidence: number;
  readonly resolutionConfidence: number;
  readonly method: string;
}

export interface FileDependenciesResponse {
  readonly fileId: string;
  readonly path: string;
  readonly dependencies: readonly Dependency[];
}

export interface DependencyGraphNode {
  readonly id: string;
  readonly path?: string;
  readonly name: string;
  readonly kind: "file" | "package" | "external";
  readonly language?: string;
  readonly external?: boolean;
}

export interface DependencyGraphEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: string;
  readonly resolved: boolean;
  readonly external: boolean;
  readonly confidence: number;
}

export interface DependencyGraph {
  readonly focus: string;
  readonly direction: string;
  readonly depth: number;
  readonly nodes: readonly DependencyGraphNode[];
  readonly edges: readonly DependencyGraphEdge[];
  readonly truncated: boolean;
}

export interface BatchContentItem {
  readonly id: string;
  readonly path: string;
  readonly language?: string;
  readonly content: string;
  readonly encoding: string;
  readonly binary: boolean;
  readonly truncated: boolean;
  readonly size: number;
  readonly lines: number;
  readonly error?: string;
}

export interface BatchContentResponse {
  readonly items: readonly BatchContentItem[];
}
export type RelationKind =
  | "include"
  | "import"
  | "using"
  | "namespace"
  | "module"
  | "implementation"
  | "dependency";

export type RelationCertainty = "certain" | "probable" | "approximate";

export type RelationGranularity = "file" | "folder";

export interface RelationNode {
  readonly id: string;
  readonly path?: string;
  readonly name: string;
  readonly kind: "file" | "folder";
  readonly language?: string;
  readonly folderId?: string;
  readonly depth?: number;
  readonly direct?: boolean;
}

export interface RelationEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: RelationKind;
  readonly certainty: RelationCertainty;
  readonly count: number;
  readonly resolved: boolean;
  readonly external: boolean;
  readonly confidence: number;
  readonly resolutionConfidence: number;
  readonly reason?: string;
  readonly line?: number;
  readonly fromPath?: string;
  readonly toPath?: string;
  readonly kinds?: Readonly<Record<string, number>>;
}

export interface RelationsGraph {
  readonly scope: "overview" | "neighborhood";
  readonly granularity: RelationGranularity;
  readonly focus?: string;
  readonly direction?: "out" | "in" | "both";
  readonly depth?: number;
  readonly nodes: readonly RelationNode[];
  readonly edges: readonly RelationEdge[];
  readonly totalEdges: number;
  readonly hiddenEdges: number;
  readonly files: number;
  readonly folders: number;
  readonly external: number;
  readonly unresolved: number;
  readonly kinds: Readonly<Record<string, number>>;
  readonly truncated: boolean;
  readonly generatedAt: string;
}
