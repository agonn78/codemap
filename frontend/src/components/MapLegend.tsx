import { useMemo } from "react";
import type { ReactNode } from "react";
import type { GitFileStatus, MapColorMode } from "../types";
import {
  MAP_COLOR_MODES,
  MAP_COLOR_MODE_LABELS,
  colorCss,
  colorLegend,
} from "../canvas/renderer/theme";
import styles from "./MapLegend.module.css";

export interface MapLegendProps {
  readonly mode: MapColorMode;
  readonly onModeChange: (mode: MapColorMode) => void;
  readonly gitStatuses?: ReadonlyMap<string, GitFileStatus>;
  readonly allowGit?: boolean;
}

const MODE_HINTS: Readonly<Record<MapColorMode, string>> = {
  language: "extension",
  size: "petit → grand",
  age: "récent → ancien",
  git: "état du fichier",
};

export function MapLegend(props: MapLegendProps): ReactNode {
  const entries = colorLegend(props.mode);
  const activeLabel = MAP_COLOR_MODE_LABELS[props.mode];
  const gitCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!props.gitStatuses) return counts;
    for (const status of props.gitStatuses.values()) {
      counts[status] = (counts[status] ?? 0) + 1;
    }
    return counts;
  }, [props.gitStatuses]);

  const gitEmpty =
    props.mode === "git" && (!props.gitStatuses || props.gitStatuses.size === 0);

  return (
    <section
      className={styles.legend}
      data-codemap-blur="true"
      aria-label="Légende des couleurs de la carte"
    >
      <div className={styles.modes} role="group" aria-label="Mode de couleur de la carte">
        {MAP_COLOR_MODES.filter((mode) => mode !== "git" || props.allowGit !== false).map((mode) => {
          const active = mode === props.mode;
          const label = MAP_COLOR_MODE_LABELS[mode];
          return (
            <button
              key={mode}
              type="button"
              className={styles.mode}
              aria-pressed={active}
              aria-label={"Colorer la carte par " + label.toLowerCase()}
              title={"Colorer la carte par " + label.toLowerCase()}
              onClick={() => {
                if (!active) props.onModeChange(mode);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className={styles.head}>
        <span className={styles.title}>{activeLabel}</span>
        <span className={styles.hint}>{MODE_HINTS[props.mode]}</span>
      </div>
      <ul
        className={styles.items}
        aria-label={"Couleurs pour " + activeLabel}
        tabIndex={0}
      >
        {entries.map((entry) => {
          const count = props.mode === "git" ? gitCounts[entry.key] : undefined;
          return (
            <li key={entry.key} className={styles.item}>
              <span
                className={styles.swatch}
                style={{ backgroundColor: colorCss(entry.color) }}
                aria-hidden="true"
              />
              <span className={styles.label}>{entry.label}</span>
              {count !== undefined && count > 0 ? (
                <span className={styles.count}>{count.toLocaleString("fr-FR")}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {gitEmpty ? (
        <p className={styles.note}>
          Aucun statut Git fourni : les tuiles reprennent les couleurs de langage.
        </p>
      ) : null}
    </section>
  );
}