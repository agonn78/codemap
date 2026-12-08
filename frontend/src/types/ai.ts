import type { Dependency, FileSymbol } from "./project";

export interface AIDownloadStatus {
  readonly state: "idle" | "downloading" | "verifying" | "done" | "error";
  readonly bytes: number;
  readonly total: number;
  readonly error?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
}

export interface AIModelStatus {
  readonly id: string;
  readonly displayName: string;
  readonly repo: string;
  readonly filename: string;
  readonly path: string;
  readonly present: boolean;
  readonly verified: boolean;
  readonly external: boolean;
  readonly size: number;
  readonly expectedSize: number;
  readonly download: AIDownloadStatus;
}

export interface AIEngineStatus {
  readonly available: boolean;
  readonly external: boolean;
  readonly kind: "llama-server" | "external" | string;
  readonly path?: string;
  readonly state: "unavailable" | "stopped" | "starting" | "ready" | "error";
  readonly modelLoaded: boolean;
  readonly lastError?: string;
  readonly lastUsedAt?: string;
  readonly logTail?: string;
  readonly idleUnloadSeconds: number;
}

export interface AISettings {
  readonly temperature: number;
  readonly topP: number;
  readonly maxTokens: number;
  readonly contextSize: number;
  readonly threads: number;
  readonly idleUnloadSeconds: number;
  readonly runtimePath: string;
}

export interface AIStatus {
  readonly experimental: boolean;
  readonly engine: AIEngineStatus;
  readonly model: AIModelStatus;
  readonly settings: AISettings;
  readonly cache: { readonly entries: number };
  readonly promptVersion: string;
}

export interface AIFacts {
  readonly fileId: string;
  readonly path: string;
  readonly language: string;
  readonly size: number;
  readonly lines: number;
  readonly truncated: boolean;
  readonly contentBytes: number;
  readonly symbols: readonly FileSymbol[];
  readonly dependencies: readonly Dependency[];
  readonly projectName: string;
  readonly projectFiles: number;
  readonly projectFolders: number;
  readonly folder?: string;
}

export interface AIMeta {
  readonly fileId: string;
  readonly path: string;
  readonly cached: boolean;
  readonly model: string;
  readonly facts: AIFacts;
  readonly startedAt: string;
}

export interface AIDone {
  readonly fileId: string;
  readonly path: string;
  readonly cached: boolean;
  readonly model: string;
  readonly generatedAt: string;
  readonly durationMs: number;
}
