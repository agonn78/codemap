import type { ReactNode } from "react";
import type { AIModelStatus, AIStatus } from "../types";
import type { AIController } from "../features/ai/useAI";
import { formatBytes } from "../utils/format";
import styles from "./AiPanels.module.css";

export interface AiModelsManagerProps {
  readonly status: AIStatus;
  readonly controller: AIController;
}

function isSelected(model: AIModelStatus, status: AIStatus): boolean {
  return model.selected ?? model.id === status.model.id;
}

function isDownloading(model: AIModelStatus): boolean {
  return model.download.state === "downloading" || model.download.state === "verifying";
}

function downloadPercent(model: AIModelStatus): number {
  const { bytes, total } = model.download;
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((bytes / total) * 100)));
}

export function AiModelsManager(props: AiModelsManagerProps): ReactNode {
  const { status, controller } = props;
  const listed: readonly AIModelStatus[] =
    status.models && status.models.length > 0 ? status.models : [status.model];
  // A curated entry and a scanned file can point at the same path (for
  // example with --ai-model). Keep one row, preferring the selected entry.
  const byPath = new Map<string, AIModelStatus>();
  for (const model of listed) {
    const key = (model.path || model.filename || model.id).toLowerCase();
    const current = byPath.get(key);
    if (!current || (!isSelected(current, status) && isSelected(model, status))) {
      byPath.set(key, model);
    }
  }
  const deduped = [...byPath.values()];
  // The selected model must stay visible even if a backend only lists curated entries.
  const models: readonly AIModelStatus[] = deduped.some(
    (model) => model.id === status.model.id,
  )
    ? deduped
    : [...deduped, status.model];
  const busy = controller.modelBusy;
  const anyDownloading = models.some(isDownloading);

  return (
    <section className={styles.card} aria-label="Modèles IA">
      <div className={styles.cardHead}>
        <div>
          <span className={styles.cardEyebrow}>Bibliothèque locale</span>
          <span className={styles.cardTitle}>Modèles</span>
        </div>
        <span className={styles.badges}>
          <span className={styles.badge}>{models.length} modèle(s)</span>
        </span>
      </div>

      <div className={styles.modelList}>
        {models.map((model) => {
          const selected = isSelected(model, status);
          const downloading = isDownloading(model);
          const percent = downloadPercent(model);
          const size = model.present ? model.size : model.expectedSize;
          const meta = [
            formatBytes(size),
            model.quantization,
            model.present ? (model.verified ? "vérifié" : "installé") : "catalogue",
          ].filter((value): value is string => Boolean(value));

          return (
            <article
              key={model.id}
              className={
                styles.modelItem +
                (selected ? " " + styles.modelItemSelected : "")
              }
              aria-current={selected ? "true" : undefined}
            >
              <div className={styles.modelHead}>
                <span className={styles.modelName} title={model.displayName}>
                  {model.displayName}
                </span>
                <span className={styles.modelBadges}>
                  {selected ? (
                    <span className={styles.badge + " " + (styles.toneOk ?? "")}>
                      Sélectionné
                    </span>
                  ) : null}
                  {model.external ? (
                    <span className={styles.badge}>Externe</span>
                  ) : null}
                  {model.curated ? (
                    <span className={styles.badge}>Catalogue</span>
                  ) : null}
                </span>
              </div>

              <div className={styles.modelMeta}>
                {meta.map((item) => (
                  <span key={item}>{item}</span>
                ))}
              </div>
              <p className={styles.modelPath} title={model.path}>
                {model.path}
              </p>

              <div className={styles.modelActions}>
                {downloading ? (
                  <>
                    <div
                      className={styles.progressTrack}
                      role="progressbar"
                      aria-label={"Téléchargement de " + model.displayName}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                    >
                      <span style={{ width: percent + "%" }} />
                    </div>
                    <div className={styles.progressMeta}>
                      <span>
                        {model.download.state === "verifying"
                          ? "Vérification SHA-256…"
                          : formatBytes(model.download.bytes) +
                            " / " +
                            formatBytes(model.download.total)}
                      </span>
                      <span>{percent} %</span>
                    </div>
                    <button
                      type="button"
                      className={styles.button + " " + styles.secondaryButton}
                      onClick={() => void controller.cancelDownload()}
                    >
                      Annuler le téléchargement
                    </button>
                  </>
                ) : (
                  <>
                    {!model.present ? (
                      <>
                        <span className={styles.modelState}>Modèle non installé</span>
                        <button
                          type="button"
                          className={styles.button + " " + styles.primaryButton}
                          onClick={() => void controller.downloadModelById(model.id)}
                          disabled={busy || anyDownloading}
                        >
                          Télécharger le modèle
                        </button>
                      </>
                    ) : (
                      <>
                        {!selected ? (
                          <button
                            type="button"
                            className={styles.button + " " + styles.secondaryButton}
                            onClick={() => void controller.selectModel(model.id)}
                            disabled={busy || anyDownloading}
                          >
                            Sélectionner
                          </button>
                        ) : null}
                        {!model.external ? (
                          <button
                            type="button"
                            className={styles.button + " " + styles.dangerButton}
                            onClick={() => {
                              const confirmed = window.confirm(
                                "Supprimer " + model.displayName + " du disque ?",
                              );
                              if (confirmed) {
                                void controller.deleteModelById(model.id);
                              }
                            }}
                            disabled={busy || anyDownloading}
                          >
                            Supprimer
                          </button>
                        ) : null}
                      </>
                    )}
                  </>
                )}
              </div>

              {model.download.state === "error" ? (
                <p className={styles.errorText}>
                  {model.download.error ?? "Téléchargement impossible."}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>

      <p className={styles.note}>
        Les modèles sont téléchargés dans le dossier de données de CodeMap. Le
        modèle sélectionné est chargé à la demande par le moteur local.
      </p>
    </section>
  );
}
