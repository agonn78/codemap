import { useEffect, useState, type ReactNode } from "react";
import type { MapEngine } from "../canvas/engine/MapEngine";
import type { FrameDiagnosticsSnapshot } from "../canvas/engine/FrameDiagnostics";
import styles from "./PerfHud.module.css";

export interface PerfHudProps {
  readonly engine: MapEngine | null;
}

/**
 * Debug overlay enabled with `?perf=1`. It polls the engine at 4 Hz so it can
 * never perturb the frame it is measuring.
 */
export function PerfHud(props: PerfHudProps): ReactNode {
  const [stats, setStats] = useState<FrameDiagnosticsSnapshot | null>(null);
  const [resolution, setResolution] = useState(1);

  useEffect(() => {
    if (!props.engine) return;
    const update = (): void => {
      setStats(props.engine?.getDiagnostics() ?? null);
      setResolution(props.engine?.getRenderResolution() ?? 1);
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [props.engine]);

  if (!stats) return null;
  const phases = stats.phases;

  return (
    <div className={styles.hud} data-testid="perf-hud" aria-hidden="true">
      <span>
        frames <b>{stats.frames}</b>
      </span>
      <span>
        dpr <b>{resolution.toFixed(2)}</b>
      </span>
      <span>
        p99 <b>{stats.p99.toFixed(1)} ms</b>
      </span>
      <span>
        max <b>{stats.max.toFixed(1)} ms</b>
      </span>
      <span>
        &gt;16.7 <b>{stats.over16}</b>
      </span>
      <span>
        &gt;33 <b>{stats.over33}</b>
      </span>
      <span>
        longtasks <b>{stats.longTasks}</b> ({stats.longTaskMs.toFixed(0)} ms)
      </span>
      <span className={styles.phases}>
        cull {phases.cull.toFixed(2)} · screen {phases.screen.toFixed(2)} · labels{" "}
        {phases.labels.toFixed(2)} · overlay {phases.overlay.toFixed(2)} · code{" "}
        {phases.listeners.toFixed(2)} · snapshot {phases.snapshot.toFixed(2)}
      </span>
    </div>
  );
}
