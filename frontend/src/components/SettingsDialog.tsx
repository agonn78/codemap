import { useRef, type ReactNode } from "react";
import type { ThemePreference } from "../types";
import { MAX_PAN_SPEED, MIN_PAN_SPEED } from "../canvas/camera/panSpeed";
import type { ScrollMode } from "../canvas/camera/scrollMode";
import { MAX_ZOOM_SPEED, MIN_ZOOM_SPEED } from "../canvas/camera/zoomSpeed";
import {
  FEATURE_DEFINITIONS,
  FEATURE_PRESETS,
  enabledFeatureCount,
  isFullPreset,
  isMinimalPreset,
  type FeatureFlags,
  type FeatureId,
  type FeaturePreset,
} from "../features/preferences/features";
import { CloseIcon } from "./icons";
import { useDialogFocus } from "../hooks/useDialogFocus";
import dialogStyles from "./Dialog.module.css";
import styles from "./SettingsDialog.module.css";

const THEME_CHOICES: ReadonlyArray<{ readonly value: ThemePreference; readonly label: string }> = [
  { value: "dark", label: "Sombre" },
  { value: "light", label: "Clair" },
  { value: "system", label: "Système" },
];

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly features: FeatureFlags;
  readonly onFeatureChange: (id: FeatureId, enabled: boolean) => void;
  readonly onFeaturePreset: (preset: FeaturePreset) => void;
  readonly theme: ThemePreference;
  readonly onThemeChange: (value: ThemePreference) => void;
  readonly zoomSpeed: number;
  readonly panSpeed: number;
  readonly scrollMode: ScrollMode;
  readonly hudVisible: boolean;
  readonly minimapVisible: boolean;
  readonly readingScrim: number;
  readonly onReadingScrimChange: (value: number) => void;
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
            <h2 className={dialogStyles.title} id="settings-title">Configuration</h2>
          </div>
          <button type="button" className={dialogStyles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>
        <div className={dialogStyles.body}>
          <div className={styles.field}>
            <div className={styles.fieldHead}>
              <span>Fonctionnalités</span>
              <output>{enabledFeatureCount(props.features)} / {FEATURE_DEFINITIONS.length}</output>
            </div>
            <div className={styles.presets} role="group" aria-label="Profils de fonctionnalités">
              {FEATURE_PRESETS.map((preset) => {
                const active =
                  preset.id === "full"
                    ? isFullPreset(props.features)
                    : isMinimalPreset(props.features);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={styles.preset + (active ? " " + styles.presetActive : "")}
                    aria-pressed={active}
                    title={preset.hint}
                    onClick={() => props.onFeaturePreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className={styles.featureGrid}>
              {FEATURE_DEFINITIONS.map((feature) => (
                <label className={styles.featureRow} key={feature.id}>
                  <input
                    type="checkbox"
                    checked={props.features[feature.id]}
                    onChange={(event) =>
                      props.onFeatureChange(feature.id, event.target.checked)
                    }
                  />
                  <span className={styles.featureText}>
                    <span>{feature.label}</span>
                    <span className={styles.featureHint}>{feature.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <span className={styles.note}>
              Désactivez ce dont vous ne servez pas pour une interface plus calme.
            </span>
          </div>

          <div className={styles.field}>
            <span className={styles.fieldHead}>Apparence</span>
            <div className={styles.segmented} role="group" aria-label="Thème de l'interface">
              {THEME_CHOICES.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  className={
                    styles.segment +
                    (props.theme === choice.value ? " " + styles.active : "")
                  }
                  aria-pressed={props.theme === choice.value}
                  onClick={() => props.onThemeChange(choice.value)}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <span className={styles.note}>
              Système suit le réglage clair/sombre de l'ordinateur.
            </span>
          </div>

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

          <div className={styles.field}>
            <div className={styles.fieldHead}>
              <label htmlFor="settings-reading-scrim">Voile de lecture</label>
              <output htmlFor="settings-reading-scrim">{Math.round(props.readingScrim * 100)} %</output>
            </div>
            <input
              id="settings-reading-scrim"
              className={styles.range}
              type="range"
              min={0}
              max={80}
              step={5}
              value={Math.round(props.readingScrim * 100)}
              onChange={(event) => props.onReadingScrimChange(Number(event.target.value) / 100)}
            />
            <span className={styles.note}>Assombrit la carte derrière la fenêtre de lecture.</span>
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