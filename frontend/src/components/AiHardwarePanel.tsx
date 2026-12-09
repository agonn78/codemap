import type { ReactNode } from "react";
import type { AIHardware } from "../types";
import { formatBytes, formatNumber } from "../utils/format";
import { formatBackend } from "./AiShared";
import styles from "./AiPanels.module.css";

export interface AiHardwarePanelProps {
  readonly hardware: AIHardware | null;
  readonly busy: boolean;
  readonly onRefresh: () => void;
}

function ramBytes(hardware: AIHardware): number {
  if (hardware.memoryBytes > 0) return hardware.memoryBytes;
  return hardware.ramBytes ?? 0;
}

function gpuMemory(gpu: AIHardware["gpus"][number]): number {
  if (gpu.memoryBytes > 0) return gpu.memoryBytes;
  return gpu.vramBytes ?? 0;
}

export function AiHardwarePanel(props: AiHardwarePanelProps): ReactNode {
  const { hardware } = props;
  return (
    <details className={styles.card}>
      <summary className={styles.summary}>
        <span className={styles.summaryText}>
          <span className={styles.summaryTitle}>Matériel détecté</span>
          {hardware ? (
            <span className={styles.modelMeta}>
              {hardware.cpuModel || "Processeur inconnu"} ·{" "}
              {formatBytes(ramBytes(hardware))} de RAM
            </span>
          ) : (
            <span className={styles.modelMeta}>Détection indisponible</span>
          )}
        </span>
        {hardware ? (
          <span className={styles.badges}>
            <span className={styles.badge + " " + (styles.toneBusy ?? "")}>
              Recommandé · {formatBackend(hardware.recommendedBackend)}
            </span>
          </span>
        ) : null}
      </summary>

      <div className={styles.cardBody}>
        {hardware ? (
          <>
            <dl className={styles.hardwareGrid}>
              <dt>Processeur</dt>
              <dd title={hardware.cpuModel}>{hardware.cpuModel || "Inconnu"}</dd>
              <dt>Cœurs</dt>
              <dd>
                {formatNumber(hardware.physicalCores)} physiques ·{" "}
                {formatNumber(hardware.logicalCores)} logiques
              </dd>
              <dt>Mémoire</dt>
              <dd>{formatBytes(ramBytes(hardware))}</dd>
              <dt>Système</dt>
              <dd>
                {hardware.os} · {hardware.arch}
              </dd>
              <dt>Backend recommandé</dt>
              <dd>{formatBackend(hardware.recommendedBackend)}</dd>
            </dl>

            <div className={styles.chips}>
              <span className={styles.chip} data-active={hardware.avx2}>
                AVX2 {hardware.avx2 ? "disponible" : "absent"}
              </span>
              <span className={styles.chip} data-active={hardware.avx512}>
                AVX-512 {hardware.avx512 ? "disponible" : "absent"}
              </span>
            </div>

            {hardware.gpus.length > 0 ? (
              <ul className={styles.gpuList} aria-label="GPU détectés">
                {hardware.gpus.map((gpu, index) => (
                  <li
                    className={styles.gpuItem}
                    key={gpu.vendor + "-" + gpu.name + "-" + index}
                  >
                    <span className={styles.gpuName} title={gpu.name}>
                      {gpu.name || "GPU inconnu"}
                    </span>
                    <span className={styles.gpuMeta}>
                      {gpu.vendor || "GPU"} · {formatBackend(gpu.backend)} ·{" "}
                      {gpuMemory(gpu) > 0 ? formatBytes(gpuMemory(gpu)) : "VRAM inconnue"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.hint}>Aucun GPU détecté.</p>
            )}
          </>
        ) : (
          <p className={styles.hint}>
            Aucune information matérielle reçue pour l'instant.
          </p>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button + " " + styles.secondaryButton}
            onClick={props.onRefresh}
            disabled={props.busy}
          >
            {props.busy ? "Détection…" : "Actualiser le matériel"}
          </button>
        </div>
      </div>
    </details>
  );
}
