import type { ReactNode } from "react";
import type { ReadingWindowSummary } from "../canvas/code/readingWindowManager";
import { CloseIcon, FileIcon } from "./icons";
import styles from "./ReadingDock.module.css";

export interface ReadingDockProps {
  readonly windows: readonly ReadingWindowSummary[];
  readonly onFocus: (id: string) => void;
  readonly onClose: (id: string) => void;
  readonly onTile: () => void;
  readonly onResetLayout: () => void;
  readonly onCompare: () => void;
}

export function ReadingDock(props: ReadingDockProps): ReactNode {
  if (props.windows.length === 0) return null;
  const minimized = props.windows.filter((window) => window.minimized).length;
  return (
    <div className={styles.dock} role="toolbar" aria-label="Fenêtres de lecture">
      <span className={styles.title}>
        Lecture · {props.windows.length}
        {minimized > 0 ? " · " + minimized + " réduite" + (minimized > 1 ? "s" : "") : ""}
      </span>
      <div className={styles.tabs}>
        {props.windows.map((window) => (
          <div
            key={window.id}
            className={
              styles.tab +
              (window.active ? " " + styles.active : "") +
              (window.minimized ? " " + styles.minimized : "")
            }
          >
            <button
              type="button"
              className={styles.tabMain}
              onClick={() => props.onFocus(window.id)}
              title={window.path}
              aria-label={"Ouvrir " + window.name}
            >
              <FileIcon size={12} />
              <span className={styles.name}>{window.name}</span>
              {window.minimized ? <span className={styles.badge}>réduit</span> : null}
            </button>
            <button
              type="button"
              className={styles.close}
              onClick={() => props.onClose(window.id)}
              title={"Fermer " + window.name}
              aria-label={"Fermer " + window.name}
            >
              <CloseIcon size={11} />
            </button>
          </div>
        ))}
      </div>
      <div className={styles.actions}>
        {props.windows.length > 1 ? (
          <button type="button" onClick={props.onCompare} title="Comparer deux fichiers">
            Comparer
          </button>
        ) : null}
        {props.windows.filter((window) => !window.minimized).length > 1 ? (
          <>
            <button type="button" onClick={props.onTile} title="Disposer côte à côte">
              Côte à côte
            </button>
            <button type="button" onClick={props.onResetLayout} title="Revenir à une disposition libre">
              Libre
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}