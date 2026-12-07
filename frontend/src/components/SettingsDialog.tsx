import { useRef, type ReactNode } from "react";
import { MAX_PAN_SPEED, MIN_PAN_SPEED } from "../canvas/camera/panSpeed";
import type { ScrollMode } from "../canvas/camera/scrollMode";
import { MAX_ZOOM_SPEED, MIN_ZOOM_SPEED } from "../canvas/camera/zoomSpeed";
import { CloseIcon } from "./icons";
import { useDialogFocus } from "../hooks/useDialogFocus";
import dialogStyles from "./Dialog.module.css";
import styles from "./SettingsDialog.module.css";

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly zoomSpeed: number;
  readonly panSpeed: number;
  readonly scrollMode: ScrollMode;
  readonly hudVisible: boolean;
  readonly minimapVisible: boolean;
  readonly onHudVisibleChange: (value: boolean) => void;
  readonly onMinimapVisibleChange: (value: boolean) => void;
  readonly onZoomSpeedChange: (value: number) => void;
  readonly onPanSpeedChange: (value: number) => void;
  readonly onScrollModeChange: (value: ScrollMode) => void;
  readonly onReset: () => void;
  readonly onClose: () => void;
}

export function SettingsDialog(props: SettingsDialogProps): ReactNode {
  const dialogRef = useRef<HTMLElement | null>(null);
  useDialogFocus(props.open, dialogRef, props.onClose);

  if (!props.open) return null;

  const zoomPercent = Math.round(props.zoomSpeed * 100);
  const panPercent = Math.round(props.panSpeed * 100);

  return (
    <div
      className={dialogStyles.overlay}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={dialogStyles.dialog + " " + dialogStyles.settings}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <header className={dialogStyles.header}>
          <div>
            <span className={dialogStyles.eyebrow}>Préférences</span>
            <h2 className={dialogStyles.title} id="settings-title">Interaction</h2>
          </div>
          <button type="button" className={dialogStyles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>
        <div className={dialogStyles.body}>
          <div className={styles.field}>
            <div className={styles.fieldHead}>
              <label htmlFor="settings-zoom-speed">Vitesse de zoom</label>
              <output htmlFor="settings-zoom-speed">{zoomPercent} %</output>
            </div>
            <input
              id="settings-zoom-speed"
              className={styles.range}
              type="range"
              min={Math.round(MIN_ZOOM_SPEED * 100)}
              max={Math.round(MAX_ZOOM_SPEED * 100)}
              step={5}
              value={zoomPercent}
              data-autofocus
              onChange={(event) => props.onZoomSpeedChange(Number(event.target.value) / 100)}
            />
            <span className={styles.note}>Molette, pincement du trackpad et gestes Safari.</span>
          </div>

          <div className={styles.field}>
            <div className={styles.fieldHead}>
              <label htmlFor="settings-pan-speed">Vitesse de déplacement</label>
              <output htmlFor="settings-pan-speed">{panPercent} %</output>
            </div>
            <input
              id="settings-pan-speed"
              className={styles.range}
              type="range"
              min={Math.round(MIN_PAN_SPEED * 100)}
              max={Math.round(MAX_PAN_SPEED * 100)}
              step={5}
              value={panPercent}
              onChange={(event) => props.onPanSpeedChange(Number(event.target.value) / 100)}
            />
            <span className={styles.note}>Glisser et flèches / WASD.</span>
          </div>

          <div className={styles.field}>
            <span className={styles.fieldHead}>Défilement à deux doigts</span>
            <div className={styles.segmented} role="group" aria-label="Comportement du défilement à deux doigts">
              <button
                type="button"
                className={styles.segment + (props.scrollMode === "pan" ? " " + styles.active : "")}
                aria-pressed={props.scrollMode === "pan"}
                onClick={() => props.onScrollModeChange("pan")}
              >
                Déplacer
              </button>
              <button
                type="button"
                className={styles.segment + (props.scrollMode === "zoom" ? " " + styles.active : "")}
                aria-pressed={props.scrollMode === "zoom"}
                onClick={() => props.onScrollModeChange("zoom")}
              >
                Zoomer
              </button>
            </div>
            <span className={styles.note}>
              Le pincement zoome toujours. Sur macOS, deux doigts déplacent par défaut.
            </span>
          </div>

          <div className={styles.field}>
            <span className={styles.fieldHead}>Affichage</span>
            <label className={styles.toggle}>
              <input
                type="checkbox"
                checked={props.hudVisible}
                onChange={(event) => props.onHudVisibleChange(event.target.checked)}
              />
              HUD de zoom et vitesses
            </label>
            <label className={styles.toggle}>
              <input
                type="checkbox"
                checked={props.minimapVisible}
                onChange={(event) => props.onMinimapVisibleChange(event.target.checked)}
              />
              Mini-carte
            </label>
            <span className={styles.note}>Raccourcis H et M pour les masquer ou les afficher.</span>
          </div>
        </div>
        <footer className={styles.footer}>
          <button type="button" className={styles.reset} onClick={props.onReset}>
            Réinitialiser
          </button>
          <button type="button" className={styles.done} onClick={props.onClose}>
            Terminé
          </button>
        </footer>
      </section>
    </div>
  );
}