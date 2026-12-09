import type { ReactNode } from "react";
import type { AIStatus } from "../types";
import { formatBackend, formatBackendSource } from "./AiShared";
import styles from "./AiPanels.module.css";

export interface AiEngineCardProps {
  readonly status: AIStatus;
  readonly busy: boolean;
  readonly onLoad: () => void;
  readonly onUnload: () => void;
}

interface EngineStateBadge {
  readonly label: string;
  readonly tone: string;
}

function badgeFor(state: string): EngineStateBadge {
  switch (state) {
    case "ready":
      return { label: "Prêt", tone: styles.toneOk ?? "" };
    case "starting":
      return { label: "Démarrage", tone: styles.toneBusy ?? "" };
    case "error":
      return { label: "Erreur", tone: styles.toneError ?? "" };
    case "unavailable":
    case "stopped":
    default:
      return { label: "Arrêté", tone: styles.toneMuted ?? "" };
  }
}

export function AiEngineCard(props: AiEngineCardProps): ReactNode {
  const { status, busy } = props;
  const { engine, settings, model, hardware } = status;
  const badge = badgeFor(engine.state);
  const selectedBackend = settings.backend ?? "auto";
  const recommended = hardware?.recommendedBackend || engine.backend;
  const selectedLabel =
    selectedBackend === "auto"
      ? "Auto · " + formatBackend(recommended)
      : formatBackend(selectedBackend);
  const source = formatBackendSource(engine.backendSource, engine.bundled);
  const modelLabel = !model.present
    ? "Modèle non installé"
    : engine.modelLoaded
      ? model.displayName + " · chargé"
      : model.displayName + " · prêt";

  return (
    <section className={styles.card} aria-label="État du moteur IA">
      <div className={styles.cardHead}>
        <div>
          <span className={styles.cardEyebrow}>Inférence locale</span>
          <span className={styles.cardTitle}>Moteur</span>
        </div>
        <div className={styles.badges}>
          <span
            className={styles.badge + " " + badge.tone}
            role="status"
            aria-live="polite"
          >
            {badge.label}
          </span>
          <span
            className={styles.badge + " " + (styles.toneBusy ?? "")}
            title="Backend sélectionné dans les paramètres"
          >
            {selectedLabel}
          </span>
        </div>
      </div>

      <div className={styles.rows}>
        <div className={styles.row}>
          <span className={styles.rowLabel}>Modèle</span>
          <span className={styles.rowValue} title={model.displayName}>
            {modelLabel}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.rowLabel}>Backend sélectionné</span>
          <span className={styles.rowValue}>{selectedLabel}</span>
        </div>
        <div className={styles.row}>
          <span className={styles.rowLabel}>Recommandé</span>
          <span className={styles.rowValue}>
            {formatBackend(recommended)}
            {hardware ? "" : " · matériel non détecté"}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.rowLabel}>Source</span>
          <span className={styles.rowValue}>{source}</span>
        </div>
        {engine.runtimeVersion ? (
          <div className={styles.row}>
            <span className={styles.rowLabel}>Runtime</span>
            <span className={styles.rowValue + " " + styles.rowValueMono}>
              {engine.runtimeVersion}
            </span>
          </div>
        ) : null}
      </div>

      {!engine.external ? (
        <div className={styles.actions}>
          {!engine.modelLoaded ? (
            <button
              type="button"
              className={styles.button + " " + styles.primaryButton}
              onClick={props.onLoad}
              disabled={
                busy ||
                !engine.available ||
                !model.present ||
                engine.state === "starting"
              }
              title={
                !engine.available
                  ? "Moteur local indisponible"
                  : !model.present
                    ? "Modèle non installé"
                    : undefined
              }
            >
              {engine.state === "starting" ? "Chargement…" : "Charger le modèle"}
            </button>
          ) : (
            <button
              type="button"
              className={styles.button + " " + styles.secondaryButton}
              onClick={props.onUnload}
              disabled={busy}
            >
              Décharger
            </button>
          )}
        </div>
      ) : (
        <p className={styles.note}>Serveur externe configuré.</p>
      )}

      <p className={styles.note}>
        Backend sélectionné, non validé automatiquement. Le moteur est fourni avec
        CodeMap lorsque le runtime embarqué est présent.
      </p>
    </section>
  );
}
