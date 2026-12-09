import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SearchResult, SearchState } from "../features/search/useSearch";
import {
  ChevronDownIcon,
  FolderIcon,
  GridIcon,
  LayersIcon,
  PanelIcon,
  RelationsIcon,
  SlidersIcon,
  SparklesIcon,
  TargetIcon,
} from "./icons";
import { SearchBar } from "./SearchBar";
import styles from "./TopBar.module.css";

export interface TopBarProps {
  readonly projectName: string;
  readonly version?: string | null;
  readonly mode: "demo" | "project";
  readonly panelOpen: boolean;
  readonly showSearch: boolean;
  readonly liveActive: boolean;
  readonly livePaused: boolean;
  readonly onToggleLive: () => void;
  readonly showRelations: boolean;
  readonly relationsActive: boolean;
  readonly onToggleRelations: () => void;
  readonly showAI?: boolean;
  readonly aiOpen?: boolean;
  readonly aiStatusLabel?: string;
  readonly onToggleAI?: () => void;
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
        <span className={styles.modeTag}>{props.mode === "project" ? "réel" : "démo"}</span>
      </div>

      {props.showSearch ? (
        <SearchBar search={props.search} onSelect={props.onSelectSearchResult} />
      ) : (
        <span className={styles.searchSpacer} aria-hidden="true" />
      )}

      <div className={styles.actions}>
        <TopBarMenu
          label="Projet"
          ariaLabel="Projet et démonstration"
          icon={<FolderIcon size={15} />}
        >
          <div className={styles.menuHeader}>Projet</div>
          <MenuItem
            icon={<FolderIcon size={14} />}
            label="Ouvrir un dossier réel…"
            hint="Sélecteur natif"
            onSelect={props.onOpenProject}
          />
          <MenuItem
            icon={<GridIcon size={14} />}
            label={props.busy ? "Construction…" : "Charger la démonstration"}
            hint={props.demoFileCount.toLocaleString("fr-FR") + " fichiers"}
            disabled={props.busy}
            onSelect={props.onLoadDemo}
          />
          <div className={styles.menuSeparator} />
          <MenuItem
            icon={<TargetIcon size={14} />}
            label="Recentrer la carte"
            hint="F"
            onSelect={props.onRecenter}
          />
        </TopBarMenu>

        <TopBarMenu
          label="Modes"
          ariaLabel="Modes expérimentaux"
          icon={<LayersIcon size={15} />}
          active={props.relationsActive || props.liveActive}
        >
          <div className={styles.menuHeader}>Modes expérimentaux</div>
          {props.showRelations ? (
            <MenuItem
              label="Relations"
              hint="Inclusions, imports et dépendances"
              badge
              checked={props.relationsActive}
              onSelect={props.onToggleRelations}
              icon={<RelationsIcon size={14} />}
            />
          ) : null}
          <MenuItem
            label="AI Live Observatory"
            hint={
              props.liveActive
                ? props.livePaused
                  ? "Session active · en pause"
                  : "Session active"
                : "Suivi manuel des agents"
            }
            badge
            checked={props.liveActive}
            onSelect={props.onToggleLive}
          />
        </TopBarMenu>

        {props.showAI ? (
          <button
            type="button"
            className={styles.iconAction}
            onClick={props.onToggleAI}
            aria-pressed={props.aiOpen}
            title={
              "AI Explain" +
              (props.aiStatusLabel ? " · " + props.aiStatusLabel : "")
            }
            aria-label={props.aiOpen ? "Fermer AI Explain" : "Ouvrir AI Explain"}
          >
            <SparklesIcon size={15} />
          </button>
        ) : null}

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

function TopBarMenu(props: {
  readonly label: string;
  readonly ariaLabel: string;
  readonly icon: ReactNode;
  readonly active?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "Tab") {
        setOpen(false);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") {
        return;
      }
      const items = Array.from(
        rootRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [],
      );
      if (items.length === 0) return;
      event.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLElement);
      let next = 0;
      if (event.key === "End") next = items.length - 1;
      else if (event.key === "ArrowUp") next = current <= 0 ? items.length - 1 : current - 1;
      else if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
      items[next]?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    const frame = window.requestAnimationFrame(() => {
      rootRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(frame);
    };
  }, [open]);

  return (
    <div className={styles.menuWrap} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={styles.menuButton}
        data-active={props.active ? "true" : "false"}
        aria-haspopup="menu"
        aria-expanded={open}
        title={props.ariaLabel}
        onClick={() => setOpen((value) => !value)}
      >
        {props.icon}
        <span className={styles.menuLabel}>{props.label}</span>
        <ChevronDownIcon size={12} className={styles.chevron} />
      </button>
      {open ? (
        <div
          className={styles.menu}
          role="menu"
          aria-label={props.ariaLabel}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('[role^="menuitem"]')) setOpen(false);
          }}
        >
          {props.children}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem(props: {
  readonly label: string;
  readonly hint?: string;
  readonly icon?: ReactNode;
  readonly badge?: boolean;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}): ReactNode {
  const isCheckbox = props.checked !== undefined;
  return (
    <button
      type="button"
      role={isCheckbox ? "menuitemcheckbox" : "menuitem"}
      aria-checked={isCheckbox ? props.checked : undefined}
      className={styles.menuItem}
      disabled={props.disabled}
      onClick={props.onSelect}
    >
      <span className={styles.menuCheck} aria-hidden="true">
        {isCheckbox ? (props.checked ? "✓" : "") : props.icon}
      </span>
      <span className={styles.menuItemText}>
        <span className={styles.menuItemLabel}>
          {props.label}
          {props.badge ? <span className={styles.menuBadge}>Expérimental</span> : null}
        </span>
        {props.hint ? <span className={styles.menuItemHint}>{props.hint}</span> : null}
      </span>
    </button>
  );
}
