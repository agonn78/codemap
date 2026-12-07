import type { CodeMapDataset } from "../../types";
import type { LayoutResult, LayoutStrategy } from "../../types/layout";
import { IncrementalTreemapLayoutStrategy } from "./IncrementalTreemapLayoutStrategy";
import {
  LAYOUT_PROTOCOL_VERSION,
  deserializeLayout,
  toLayoutDatasetPayload,
  type LayoutWorkerMessage,
} from "./layoutProtocol";

export class LayoutCancelledError extends Error {
  constructor() {
    super("Layout request cancelled");
    this.name = "LayoutCancelledError";
  }
}

interface PendingRequest {
  readonly id: number;
  readonly resolve: (layout: LayoutResult) => void;
  readonly reject: (error: Error) => void;
}

export interface LayoutRunnerOptions {
  readonly useWorker?: boolean;
  readonly fallbackStrategy?: LayoutStrategy;
}

export class LayoutRunner {
  private worker: Worker | null = null;
  private pending: PendingRequest | null = null;
  private timeout: number | null = null;
  private sequence = 0;
  private workerFailed = false;
  private readonly useWorker: boolean;
  private readonly fallbackStrategy: LayoutStrategy;

  constructor(options: LayoutRunnerOptions = {}) {
    this.useWorker = options.useWorker ?? true;
    this.fallbackStrategy =
      options.fallbackStrategy ?? new IncrementalTreemapLayoutStrategy();
  }

  compute(dataset: CodeMapDataset): Promise<LayoutResult> {
    if (!this.useWorker || this.workerFailed || typeof Worker === "undefined") {
      return Promise.resolve(this.computeSync(dataset));
    }

    if (this.pending) {
      this.worker?.terminate();
      this.worker = null;
      const previous = this.pending;
      this.pending = null;
      previous.reject(new LayoutCancelledError());
    }

    const worker = this.ensureWorker();
    if (!worker) return Promise.resolve(this.computeSync(dataset));
    const id = ++this.sequence;
    return new Promise<LayoutResult>((resolve, reject) => {
      this.pending = { id, resolve, reject };
      this.timeout = window.setTimeout(() => {
        this.timeout = null;
        const pending = this.pending;
        this.pending = null;
        worker.terminate();
        this.worker = null;
        if (pending) pending.reject(new Error("Layout worker timeout"));
      }, 30_000);
      worker.postMessage({
        type: "layout.request",
        version: LAYOUT_PROTOCOL_VERSION,
        requestId: id,
        dataset: toLayoutDatasetPayload(dataset),
      });
    });
  }

  computeSync(dataset: CodeMapDataset): LayoutResult {
    return { ...this.fallbackStrategy.compute(dataset), source: "main" };
  }

  /** Drops the worker-side and fallback incremental caches. */
  reset(): void {
    this.fallbackStrategy.reset?.();
    this.worker?.postMessage({
      type: "layout.reset",
      version: LAYOUT_PROTOCOL_VERSION,
    });
  }

  destroy(): void {
    if (this.pending) {
      this.pending.reject(new LayoutCancelledError());
      this.pending = null;
    }
    if (this.timeout !== null) window.clearTimeout(this.timeout);
    this.timeout = null;
    this.worker?.terminate();
    this.worker = null;
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    try {
      const worker = new Worker(new URL("./layout.worker.ts", import.meta.url), {
        type: "module",
        name: "codemap-layout",
      });
      worker.onmessage = (event: MessageEvent<LayoutWorkerMessage>) => {
        const message = event.data;
        const pending = this.pending;
        if (!pending) return;
        if (!message || message.version !== LAYOUT_PROTOCOL_VERSION) {
          this.pending = null;
          if (this.timeout !== null) window.clearTimeout(this.timeout);
          this.timeout = null;
          pending.reject(new Error("Unsupported layout worker response"));
          return;
        }
        if (pending.id !== message.requestId) return;
        this.pending = null;
        if (this.timeout !== null) window.clearTimeout(this.timeout);
        this.timeout = null;
        if (message.type === "layout.result") {
          pending.resolve({ ...deserializeLayout(message.layout), source: "worker" });
        } else {
          pending.reject(new Error(message.message));
        }
      };
      worker.onerror = (event) => {
        this.workerFailed = true;
        this.worker?.terminate();
        this.worker = null;
        const pending = this.pending;
        this.pending = null;
        if (pending) pending.reject(new Error(event.message || "Layout worker failed"));
      };
      this.worker = worker;
      return worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }
}
