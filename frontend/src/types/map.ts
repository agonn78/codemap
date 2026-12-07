import type { Rect } from "./codemap";

export type LodLevel = "far" | "mid" | "near";

export interface CameraState {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export interface LodProfile {
  readonly level: LodLevel;
  readonly showFiles: boolean;
  readonly showFileLabels: boolean;
  readonly folderMaxDepth: number;
  readonly folderLabelMaxDepth: number;
  readonly label: string;
}

export interface MapSnapshot {
  readonly camera: CameraState;
  readonly viewportWorld: Rect;
  readonly lod: LodLevel;
  readonly lodLabel: string;
  readonly visibleFiles: number;
  readonly visibleFolders: number;
  readonly totalFiles: number;
  readonly totalFolders: number;
  readonly frameRate: number;
  readonly layoutMs: number;
  readonly layoutMode: "full" | "incremental";
  readonly layoutSource: "worker" | "main" | "unknown";
  readonly buildMs: number;
  readonly chunksVisible: number;
  readonly chunksTotal: number;
}

export interface MapSelection {
  readonly id: string;
  readonly kind: "file" | "folder";
}

export interface HitResult {
  readonly id: string;
  readonly kind: "file" | "folder";
  readonly box: Rect;
}

/** How file and folder tiles are coloured on the map. */
export type MapColorMode = "language" | "size" | "age" | "git";

/** Git porcelain status accepted by the `git` colour mode. */
export type GitFileStatus =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "untracked"
  | "conflict"
  | "clean";
