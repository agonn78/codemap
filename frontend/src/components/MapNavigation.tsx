import type { ReactNode } from "react";
import type { BreadcrumbItem } from "../features/navigation/navigationHistory";
import styles from "./MapNavigation.module.css";

export interface MapNavigationProps {
  readonly items: readonly BreadcrumbItem[];
  readonly canBack: boolean;
  readonly canForward: boolean;
  readonly onBack: () => void;
  readonly onForward: () => void;
  readonly onHome: () => void;
  readonly onNavigate: (id: string) => void;
}

/**
 * Compact floating breadcrumb and camera history. It stays out of the way of
 * the map while giving a reliable "where am I / go back" affordance.
 */
export function MapNavigation(props: MapNavigationProps): ReactNode {
  return (
    <nav
      className={styles.bar}
      data-codemap-blur="true"
      aria-label="Fil d'Ariane et historique de navigation"
    >
      <div className={styles.history}>
        <button
          type="button"
          className={styles.historyButton}
          onClick={props.onBack}
          disabled={!props.canBack}
          title="Vue précédente (Alt+←)"
          aria-label="Vue précédente"
        >
          ‹
        </button>
        <button
          type="button"
          className={styles.historyButton}
          onClick={props.onForward}
          disabled={!props.canForward}
          title="Vue suivante (Alt+→)"
          aria-label="Vue suivante"
        >
          ›
        </button>
        <button
          type="button"
          className={styles.homeButton}
          onClick={props.onHome}
          title="Vue globale du projet (F)"
          aria-label="Vue globale du projet"
        >
          ⌂
        </button>
      </div>
      <span className={styles.divider} aria-hidden="true" />
      <ol className={styles.path}>
        {props.items.map((item, index) => {
          const last = index === props.items.length - 1;
          if (!item.id) {
            return (
              <li key={"ellipsis-" + index} className={styles.segment}>
                <span className={styles.ellipsis}>…</span>
                <span className={styles.chevron} aria-hidden="true">›</span>
              </li>
            );
          }
          return (
            <li key={item.id} className={styles.segment}>
              <button
                type="button"
                className={styles.segmentButton + (last ? " " + styles.current : "")}
                onClick={() => props.onNavigate(item.id)}
                title={item.name}
                aria-current={last ? "location" : undefined}
              >
                {item.name}
              </button>
              {last ? null : <span className={styles.chevron} aria-hidden="true">›</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}