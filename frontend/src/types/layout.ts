import type { Rect } from "./codemap";

export interface MapBox extends Rect {
  readonly id: string;
}

export interface FolderBox extends MapBox {
  readonly kind: "folder";
  readonly depth: number;
  readonly headerHeight: number;
  readonly content: Rect;
  readonly isRoot: boolean;
}

export interface FileBox extends MapBox {
  readonly kind: "file";
}

export type LayoutBox = FolderBox | FileBox;

export type LayoutMode = "full" | "incremental";

export interface LayoutResult {
  readonly strategy: string;
  readonly mode?: LayoutMode;
  readonly changedFolderIds?: readonly string[];
  readonly source?: "worker" | "main";
  readonly boxes: ReadonlyMap<string, LayoutBox>;
  readonly folders: readonly FolderBox[];
  readonly files: readonly FileBox[];
  readonly rootBox: FolderBox;
  readonly bounds: Rect;
  readonly maxDepth: number;
  readonly durationMs: number;
}

export interface LayoutStrategyOptions {
  readonly fileGap: number;
  readonly folderGap: number;
  readonly folderPadding: number;
  readonly folderHeaderHeight: number;
  readonly rootPadding: number;
  readonly aspectRatio: number;
}

export interface LayoutStrategy {
  readonly name: string;
  compute(dataset: import("./codemap").CodeMapDataset): LayoutResult;
  reset?(): void;
}
