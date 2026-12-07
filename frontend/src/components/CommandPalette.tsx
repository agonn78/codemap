import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CodeMapDataset } from "../types";
import { searchLocal, type SearchResult } from "../features/search/useSearch";
import { MOD_LABEL } from "../utils/platform";
import { CloseIcon, FileIcon } from "./icons";
import { useDialogFocus } from "../hooks/useDialogFocus";
import dialogStyles from "./Dialog.module.css";
import styles from "./CommandPalette.module.css";

export interface PaletteAction {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly keywords?: string;
  readonly run: () => void;
}

export interface CommandPaletteProps {
  readonly open: boolean;
  readonly dataset: CodeMapDataset | null;
  readonly favoriteNodes?: readonly SearchResult[];
  readonly recentNodes?: readonly SearchResult[];
  readonly actions: readonly PaletteAction[];
  readonly onOpenNode: (id: string) => void;
  readonly onClose: () => void;
}

type PaletteItem =
  | { readonly kind: "action"; readonly id: string; readonly action: PaletteAction }
  | { readonly kind: "node"; readonly id: string; readonly node: SearchResult };

export function CommandPalette(props: CommandPaletteProps): ReactNode {
  const dialogRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [deferred, setDeferred] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  useDialogFocus(props.open, dialogRef, props.onClose);

  useEffect(() => {
    if (!props.open) return;
    setQuery("");
    setDeferred("");
    setActiveIndex(0);
  }, [props.open]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDeferred(query), 140);
    return () => window.clearTimeout(timer);
  }, [query]);

  const items = useMemo<PaletteItem[]>(() => {
    const term = deferred.trim().toLowerCase();
    const favoriteItems =
      !term && props.favoriteNodes
        ? props.favoriteNodes.map<PaletteItem>((node) => ({
            kind: "node",
            id: "node:" + node.id,
            node,
          }))
        : [];
    const favoriteIds = new Set(
      (props.favoriteNodes ?? []).map((node) => node.id),
    );
    const recent =
      !term && props.recentNodes
        ? props.recentNodes
            .filter((node) => !favoriteIds.has(node.id))
            .map<PaletteItem>((node) => ({
              kind: "node",
              id: "node:" + node.id,
              node,
            }))
        : [];
    const actions = props.actions
      .filter((action) => {
        if (!term) return true;
        return (
          action.label.toLowerCase().includes(term) ||
          (action.keywords ?? "").toLowerCase().includes(term)
        );
      })
      .slice(0, 8)
      .map<PaletteItem>((action) => ({ kind: "action", id: "action:" + action.id, action }));

    const files =
      term && props.dataset
        ? searchLocal(props.dataset, deferred.trim(), "", 10)
            .filter((result) => result.type === "file")
            .map<PaletteItem>((node) => ({ kind: "node", id: "node:" + node.id, node }))
        : [];

    return [...favoriteItems, ...recent, ...actions, ...files];
  }, [
    deferred,
    props.actions,
    props.dataset,
    props.favoriteNodes,
    props.recentNodes,
  ]);

  useEffect(() => {
    if (activeIndex >= items.length) setActiveIndex(Math.max(0, items.length - 1));
  }, [items.length, activeIndex]);

  useEffect(() => {
    dialogRef.current
      ?.querySelector<HTMLElement>('[data-palette-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, items]);

  if (!props.open) return null;

  const activate = (item: PaletteItem | undefined): void => {
    if (!item) return;
    if (item.kind === "action") {
      props.onClose();
      item.action.run();
    } else {
      props.onClose();
      props.onOpenNode(item.node.id);
    }
  };

  return (
    <div
      className={dialogStyles.overlay}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={dialogStyles.dialog + " " + dialogStyles.palette}
        role="dialog"
        aria-modal="true"
        aria-labelledby="palette-title"
      >
        <header className={dialogStyles.header}>
          <div>
            <span className={dialogStyles.eyebrow}>Navigation rapide</span>
            <h2 className={dialogStyles.title} id="palette-title">Palette de commandes</h2>
          </div>
          <button type="button" className={dialogStyles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>
        <div className={dialogStyles.body}>
          <input
            className={dialogStyles.search}
            type="text"
            value={query}
            placeholder={`Fichier, symbole ou commande… (${MOD_LABEL}+K)`}
            aria-label="Rechercher une commande ou un fichier"
            data-autofocus
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((index) => Math.min(items.length - 1, index + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((index) => Math.max(0, index - 1));
              } else if (event.key === "Enter") {
                event.preventDefault();
                activate(items[activeIndex]);
              }
            }}
          />
          <div className={styles.list} role="listbox" aria-label="Résultats de la palette">
            {items.length === 0 ? (
              <div className={styles.empty}>
                {deferred.trim() ? "Aucun résultat." : "Tapez pour rechercher un fichier."}
              </div>
            ) : null}
            {items.map((item, index) => {
              const active = index === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-palette-active={active ? "true" : "false"}
                  className={styles.item + (active ? " " + styles.active : "")}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => activate(item)}
                >
                  <span className={styles.icon}>
                    {item.kind === "action" ? <span className={styles.command}>⌘</span> : <FileIcon size={14} />}
                  </span>
                  {item.kind === "action" ? (
                    <span className={styles.text}>
                      <span className={styles.name}>{item.action.label}</span>
                      {item.action.hint ? <span className={styles.meta}>{item.action.hint}</span> : null}
                    </span>
                  ) : (
                    <span className={styles.text}>
                      <span className={styles.name}>{item.node.name}</span>
                      <span className={styles.meta}>{item.node.path}</span>
                    </span>
                  )}
                  {item.kind === "node" ? <span className={styles.kind}>{item.node.extension ?? "—"}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
        <footer className={dialogStyles.footer}>
          <span>↑ ↓ pour parcourir · Entrée pour ouvrir</span>
          <span className={dialogStyles.hint}>Échap pour fermer</span>
        </footer>
      </section>
    </div>
  );
}