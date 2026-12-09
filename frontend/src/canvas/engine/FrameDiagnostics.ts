/**
 * Frame pacing and per-phase timings for the map engine. The ring buffer keeps
 * roughly five seconds of frame intervals at 60 fps so the perf HUD can report
 * p99 and missed-vsync counts without growing memory during long sessions.
 */
export type DiagnosticsPhase =
  | "cull"
  | "screen"
  | "labels"
  | "overlay"
  | "listeners"
  | "snapshot";

export interface FrameDiagnosticsSnapshot {
  readonly frames: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly over16: number;
  readonly over33: number;
  readonly longTasks: number;
  readonly longTaskMs: number;
  readonly phases: Readonly<Record<DiagnosticsPhase, number>>;
}

const CAPACITY = 300;
const VSYNC_60_MS = 16.7;

export class FrameDiagnostics {
  private readonly samples = new Float64Array(CAPACITY);
  private readonly phaseValues: Record<DiagnosticsPhase, number> = {
    cull: 0,
    screen: 0,
    labels: 0,
    overlay: 0,
    listeners: 0,
    snapshot: 0,
  };
  private cursor = 0;
  private filled = 0;
  private frames = 0;
  private over16 = 0;
  private over33 = 0;
  private longTasks = 0;
  private longTaskMs = 0;
  private observer: PerformanceObserver | null = null;

  constructor() {
    if (typeof PerformanceObserver === "undefined") return;
    try {
      this.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          this.longTasks += 1;
          this.longTaskMs += entry.duration;
        }
      });
      this.observer.observe({ entryTypes: ["longtask"] });
    } catch {
      this.observer = null;
    }
  }

  frame(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0 || deltaMs > 1_000) return;
    this.samples[this.cursor] = deltaMs;
    this.cursor = (this.cursor + 1) % CAPACITY;
    this.filled = Math.min(CAPACITY, this.filled + 1);
    this.frames += 1;
    if (deltaMs > VSYNC_60_MS) this.over16 += 1;
    if (deltaMs > 33) this.over33 += 1;
  }

  phase(name: DiagnosticsPhase, durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    const current = this.phaseValues[name];
    this.phaseValues[name] = current === 0 ? durationMs : current * 0.8 + durationMs * 0.2;
  }

  reset(): void {
    this.samples.fill(0);
    this.cursor = 0;
    this.filled = 0;
    this.frames = 0;
    this.over16 = 0;
    this.over33 = 0;
    this.longTasks = 0;
    this.longTaskMs = 0;
    for (const name of Object.keys(this.phaseValues) as DiagnosticsPhase[]) {
      this.phaseValues[name] = 0;
    }
  }

  snapshot(): FrameDiagnosticsSnapshot {
    const values: number[] = [];
    for (let index = 0; index < this.filled; index += 1) {
      const sample = this.samples[index];
      if (sample !== undefined) values.push(sample);
    }
    values.sort((left, right) => left - right);
    return {
      frames: this.frames,
      p50: percentile(values, 0.5),
      p95: percentile(values, 0.95),
      p99: percentile(values, 0.99),
      max: round(values[values.length - 1] ?? 0),
      over16: this.over16,
      over33: this.over33,
      longTasks: this.longTasks,
      longTaskMs: round(this.longTaskMs),
      phases: { ...this.phaseValues },
    };
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
  }
}

function percentile(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * ratio));
  return round(sorted[index] ?? 0);
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
