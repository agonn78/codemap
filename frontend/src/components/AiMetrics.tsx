import type { ReactNode } from "react";
import type { AIEngineStatus, AIMetrics as AIMetricsData } from "../types";
import { formatBytes, formatNumber } from "../utils/format";
import {
  formatMilliseconds,
  formatRate,
  formatTimestamp,
} from "./AiShared";
import styles from "./AiPanels.module.css";

export interface AiMetricsProps {
  readonly engine: AIEngineStatus;
}

const EMPTY_METRICS: AIMetricsData = {
  generatedTokens: 0,
  tokensPerSecond: 0,
  firstTokenMs: 0,
  ramBytes: 0,
  vramBytes: 0,
};

export function AiMetrics(props: AiMetricsProps): ReactNode {
  const metrics = props.engine.metrics ?? EMPTY_METRICS;
  const lastRun = formatTimestamp(metrics.lastRunAt ?? props.engine.lastUsedAt);

  return (
    <section className={styles.card} aria-label="Métriques d'inférence">
      <div className={styles.cardHead}>
        <div>
          <span className={styles.cardEyebrow}>Dernière exécution</span>
          <span className={styles.cardTitle}>Mesures</span>
        </div>
      </div>

      <div className={styles.metricsGrid}>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Tokens/s</span>
          <span className={styles.metricValue}>{formatRate(metrics.tokensPerSecond)}</span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Premier token</span>
          <span className={styles.metricValue}>{formatMilliseconds(metrics.firstTokenMs)}</span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>RAM</span>
          <span className={styles.metricValue}>
            {metrics.ramBytes > 0 ? formatBytes(metrics.ramBytes) : "—"}
          </span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>VRAM</span>
          <span className={styles.metricValue}>
            {metrics.vramBytes > 0 ? formatBytes(metrics.vramBytes) : "—"}
          </span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Tokens générés</span>
          <span className={styles.metricValue}>
            {metrics.generatedTokens > 0 ? formatNumber(metrics.generatedTokens) : "—"}
          </span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Dernière exécution</span>
          <span className={styles.metricValue}>{lastRun}</span>
        </div>
      </div>
    </section>
  );
}
