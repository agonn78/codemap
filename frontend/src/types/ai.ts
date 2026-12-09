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
  readonly selected: boolean;
  readonly curated: boolean;
  readonly quantization?: string;
}

export type AIBackend = "auto" | "cpu" | "cuda" | "vulkan" | "metal";

export type AIBackendSource = "configured" | "bundled" | "path" | string;

export interface AIMetrics {
  readonly generatedTokens: number;
  readonly tokensPerSecond: number;
  readonly firstTokenMs: number;
  readonly ramBytes: number;
  readonly vramBytes: number;
  readonly lastRunAt?: string;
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
  readonly backend: string;
  readonly backendSource: AIBackendSource;
  readonly bundled: boolean;
  readonly runtimeVersion?: string;
  readonly metrics: AIMetrics;
}

export interface AIGpuInfo {
  readonly vendor: string;
  readonly name: string;
  readonly backend: string;
  readonly memoryBytes: number;
  /** Compatibility alias returned by some hardware probes. */
  readonly vramBytes?: number;
}

export interface AIHardware {
  readonly os: string;
  readonly arch: string;
  readonly cpuModel: string;
  readonly physicalCores: number;
  readonly logicalCores: number;
  readonly memoryBytes: number;
  /** Compatibility alias returned by some hardware probes. */
  readonly ramBytes?: number;
  readonly avx2: boolean;
  readonly avx512: boolean;
  readonly gpus: readonly AIGpuInfo[];
  readonly recommendedBackend: string;
}

export interface AISettings {
  readonly temperature: number;
  readonly topP: number;
  readonly maxTokens: number;
  readonly contextSize: number;
  readonly threads: number;
  readonly idleUnloadSeconds: number;
  readonly runtimePath: string;
  readonly modelId: string;
  readonly backend: AIBackend;
  readonly gpuLayers: number;
  readonly batchSize: number;
  readonly ubatchSize: number;
  readonly mmap: boolean;
  readonly flashAttention: boolean;
}

export interface AIStatus {
  readonly experimental: boolean;
  readonly engine: AIEngineStatus;
  readonly model: AIModelStatus;
  readonly settings: AISettings;
  readonly cache: { readonly entries: number };
  readonly promptVersion: string;
  readonly hardware: AIHardware;
  readonly models: readonly AIModelStatus[];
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
