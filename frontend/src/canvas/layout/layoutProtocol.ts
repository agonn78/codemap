import type {
  CodeMapDataset,
  DatasetStats,
  FileNode,
  FolderNode,
  Rect,
} from "../../types";
import type {
  FileBox,
  FolderBox,
  LayoutMode,
  LayoutResult,
} from "../../types/layout";

export const LAYOUT_PROTOCOL_VERSION = 1;

export interface LayoutDatasetPayload {
  readonly projectName: string;
  readonly rootId: string;
  readonly seed: number | null;
  readonly folders: readonly FolderNode[];
  readonly files: readonly FileNode[];
  readonly stats: DatasetStats;
  readonly source?: CodeMapDataset["source"];
  readonly projectId?: string;
  readonly revision?: number;
}

export interface SerializedLayout {
  readonly strategy: string;
  readonly mode?: LayoutMode;
  readonly changedFolderIds?: readonly string[];
  readonly folders: readonly FolderBox[];
  readonly files: readonly FileBox[];
  readonly rootBox: FolderBox;
  readonly bounds: Rect;
  readonly maxDepth: number;
  readonly durationMs: number;
}

export interface LayoutRequestMessage {
  readonly type: "layout.request";
  readonly version: number;
  readonly requestId: number;
  readonly dataset: LayoutDatasetPayload;
}

export interface LayoutResetMessage {
  readonly type: "layout.reset";
  readonly version: number;
}

export interface LayoutResultMessage {
  readonly type: "layout.result";
  readonly version: number;
  readonly requestId: number;
  readonly layout: SerializedLayout;
}

export interface LayoutErrorMessage {
  readonly type: "layout.error";
  readonly version: number;
  readonly requestId: number;
  readonly message: string;
}

export type LayoutWorkerMessage = LayoutResultMessage | LayoutErrorMessage;
export type LayoutWorkerRequest = LayoutRequestMessage | LayoutResetMessage;

export function toLayoutDatasetPayload(dataset: CodeMapDataset): LayoutDatasetPayload {
  return {
    projectName: dataset.projectName,
    rootId: dataset.rootId,
    seed: dataset.seed,
    folders: dataset.folders,
    files: dataset.files,
    stats: dataset.stats,
    source: dataset.source,
    projectId: dataset.projectId,
    revision: dataset.revision,
  };
}

export function datasetFromPayload(payload: LayoutDatasetPayload): CodeMapDataset {
  const byId = new Map<string, FolderNode | FileNode>();
  for (const folder of payload.folders) byId.set(folder.id, folder);
  for (const file of payload.files) byId.set(file.id, file);
  return {
    projectName: payload.projectName,
    rootId: payload.rootId,
    seed: payload.seed,
    folders: payload.folders,
    files: payload.files,
    byId,
    stats: payload.stats,
    source: payload.source,
    projectId: payload.projectId,
    revision: payload.revision,
  };
}
export function serializeLayout(layout: LayoutResult): SerializedLayout {
  return {
    strategy: layout.strategy,
    mode: layout.mode,
    changedFolderIds: layout.changedFolderIds,
    folders: layout.folders,
    files: layout.files,
    rootBox: layout.rootBox,
    bounds: layout.bounds,
    maxDepth: layout.maxDepth,
    durationMs: layout.durationMs,
  };
}

export function deserializeLayout(layout: SerializedLayout): LayoutResult {
  const boxes = new Map<string, FolderBox | FileBox>();
  for (const folder of layout.folders) boxes.set(folder.id, folder);
  for (const file of layout.files) boxes.set(file.id, file);
  return {
    strategy: layout.strategy,
    mode: layout.mode,
    changedFolderIds: layout.changedFolderIds,
    boxes,
    folders: layout.folders,
    files: layout.files,
    rootBox: layout.rootBox,
    bounds: layout.bounds,
    maxDepth: layout.maxDepth,
    durationMs: layout.durationMs,
  };
}
