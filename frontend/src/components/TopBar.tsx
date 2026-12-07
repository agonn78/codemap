import type { ReactNode } from "react";
import type { SearchResult, SearchState } from "../features/search/useSearch";
import { FolderIcon, GridIcon, PanelIcon, SlidersIcon, TargetIcon } from "./icons";
import { plural } from "../utils/format";
import { SearchBar } from "./SearchBar";
import styles from "./TopBar.module.css";

export interface TopBarProps {
  readonly projectName: string;
  readonly version?: string | null;
  readonly fileCount: number;
  readonly folderCount: number;
  readonly mode: "demo" | "project";
  readonly panelOpen: boolean;
  readonly showSearch: boolean;
  readonly busy: boolean;
  readonly search: SearchState;
  readonly onTogglePanel: () => void;
  readonly onOpenSettings: () => void;
  readonly onRecenter: () => void;
  readonly onLoadDemo: () => void;
  readonly onOpenProject: () => void;
  readonly onSelectSearchResult: (result: SearchResult) => void;
  readonly demoFileCount: number;
}

function versionLabel(value: string): string {
  return /^\d/.test(value) ? "v" + value : value;
}

export function TopBar(props: TopBarProps): ReactNode {
  return (
    <header className={styles.bar}>
      <div className={styles.brand}>
        <span className={styles.logo} aria-hidden="true">
          <GridIcon size={17} />
        </span>
        <span className={styles.wordmark}>CodeMap</span>
        {props.version ? (
          <span className={styles.version} title="Version du binaire local">
            {versionLabel(props.version)}
          </span>
        ) : null}
      </div>

      <div className={styles.divider} aria-hidden="true" />

      <div className={styles.project} title={props.projectName}>
        <span
          className={styles.projectDot + " " + (props.mode === "project" ? styles.projectDotReal : "")}
          aria-hidden="true"
        />
        <span className={styles.projectName}>{props.projectName}</span>
        <span className={styles.projectMeta}>
          {props.fileCount.toLocaleString("fr-FR")} {plural(props.fileCount, "fichier")} ·{" "}
          {props.folderCount.toLocaleString("fr-FR")} {plural(props.folderCount, "dossier")}
        </span>
        <span className={styles.modeTag}>{props.mode === "project" ? "réel" : "démo"}</span>
      </div>

      {props.showSearch ? (
        <SearchBar search={props.search} onSelect={props.onSelectSearchResult} />
      ) : (
        <span className={styles.searchSpacer} aria-hidden="true" />
      )}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.action}
          onClick={props.onOpenProject}
          title="Ouvrir un dossier réel"
        >
          <FolderIcon size={15} />
          <span>Projet</span>
        </button>
        <button
          type="button"
          className={styles.action}
          onClick={props.onRecenter}
          title="Recentrer la carte (touche F)"
        >
          <TargetIcon size={15} />
          <span>Recentrer</span>
        </button>
        <button
          type="button"
          className={styles.primaryAction}
          onClick={props.onLoadDemo}
          disabled={props.busy}
          title={"Charger la démonstration de " + props.demoFileCount.toLocaleString("fr-FR") + " fichiers"}
        >
          <span className={styles.demoDot} aria-hidden="true" />
          {props.busy
            ? "Construction…"
            : "Démo " + props.demoFileCount.toLocaleString("fr-FR")}
        </button>
        <button
          type="button"
          className={styles.iconAction}
          onClick={props.onOpenSettings}
          title="Configuration et fonctionnalités"
          aria-label="Ouvrir la configuration"
        >
          <SlidersIcon size={16} />
        </button>
        <button
          type="button"
          className={styles.iconAction}
          onClick={props.onTogglePanel}
          aria-pressed={props.panelOpen}
          title={props.panelOpen ? "Masquer le panneau" : "Afficher le panneau"}
        >
          <PanelIcon size={16} />
        </button>
      </div>
    </header>
  );
}