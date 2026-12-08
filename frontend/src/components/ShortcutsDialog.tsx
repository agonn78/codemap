import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ScrollMode } from "../canvas/camera/scrollMode";
import { ALT_LABEL, MOD_LABEL, SHIFT_LABEL } from "../utils/platform";
import { CloseIcon } from "./icons";
import { useDialogFocus } from "../hooks/useDialogFocus";
import styles from "./Dialog.module.css";

export interface ShortcutsDialogProps {
  readonly open: boolean;
  readonly scrollMode: ScrollMode;
  readonly onClose: () => void;
}

interface Shortcut {
  readonly keys: string;
  readonly action: string;
}

const GROUPS = (scrollMode: ScrollMode): { title: string; items: Shortcut[] }[] => [
  {
    title: "Déplacement",
    items: [
      { keys: "Flèches / WASD", action: "Déplacer la caméra" },
      { keys: `${SHIFT_LABEL} + direction`, action: "Déplacement rapide" },
      { keys: "Glisser", action: "Déplacer à la souris ou au trackpad" },
      {
        keys: "Deux doigts",
        action: scrollMode === "pan" ? "Déplacer la carte" : "Zoomer sous le curseur",
      },
      { keys: `${ALT_LABEL} + ← / →`, action: "Vue précédente / suivante" },
      { keys: `${MOD_LABEL} + [ / ]`, action: "Vue précédente / suivante" },
    ],
  },
  {
    title: "Zoom",
    items: [
      { keys: "+ / =", action: "Zoom avant" },
      { keys: "−", action: "Zoom arrière" },
      { keys: "Page↑ / Page↓", action: "Zoom avant / arrière" },
      { keys: "Pincement", action: "Zoomer sous les doigts" },
      { keys: `${MOD_LABEL} + molette`, action: "Zoomer à la molette" },
      { keys: "F / 0", action: "Recentrer la carte" },
    ],
  },
  {
    title: "Recherche et navigation",
    items: [
      { keys: `${MOD_LABEL} + F`, action: "Rechercher un fichier" },
      { keys: `${MOD_LABEL} + G`, action: "Résultat suivant" },
      { keys: `${SHIFT_LABEL} + ${MOD_LABEL} + G`, action: "Résultat précédent" },
      { keys: `${MOD_LABEL} + K`, action: "Palette de commandes" },
      { keys: "Entrée", action: "Lire le fichier sélectionné" },
      { keys: "Échap", action: "Désélectionner ou fermer" },
    ],
  },
  {
    title: "Interface",
    items: [
      { keys: "H", action: "Afficher / masquer le HUD de zoom" },
      { keys: "M", action: "Afficher / masquer la mini-carte" },
      { keys: "L", action: "Afficher / masquer la légende" },
      { keys: "R", action: "Afficher / masquer les relations" },
      { keys: "?", action: "Afficher cette aide" },
      { keys: "Échap", action: "Fermer la boîte de dialogue" },
    ],
  },
];

export function ShortcutsDialog(props: ShortcutsDialogProps): ReactNode {
  const dialogRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  useDialogFocus(props.open, dialogRef, props.onClose);

  useEffect(() => {
    if (props.open) setQuery("");
  }, [props.open]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const all = GROUPS(props.scrollMode);
    if (!term) return all;
    return all
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            item.keys.toLowerCase().includes(term) || item.action.toLowerCase().includes(term),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [props.scrollMode, query]);

  if (!props.open) return null;

  return (
    <div
      className={styles.overlay}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
      >
        <header className={styles.header}>
          <div>
            <span className={styles.eyebrow}>Aide</span>
            <h2 className={styles.title} id="shortcuts-title">Raccourcis clavier</h2>
          </div>
          <button type="button" className={styles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>
        <div className={styles.body}>
          <input
            className={styles.search}
            type="search"
            value={query}
            placeholder="Filtrer les raccourcis…"
            aria-label="Filtrer les raccourcis"
            data-autofocus
            onChange={(event) => setQuery(event.target.value)}
          />
          {groups.length === 0 ? (
            <p className={styles.hint} style={{ marginTop: 14 }}>Aucun raccourci ne correspond.</p>
          ) : null}
          {groups.map((group) => (
            <div key={group.title} style={{ marginTop: 16 }}>
              <span className={styles.eyebrow}>{group.title}</span>
              {group.items.map((item) => (
                <div className={styles.row} key={item.keys + item.action}>
                  <span className={styles.label}>{item.action}</span>
                  <kbd className={styles.value}>{item.keys}</kbd>
                </div>
              ))}
            </div>
          ))}
        </div>
        <footer className={styles.footer}>
          <span>Les raccourcis utilisent les touches de votre système.</span>
          <span className={styles.hint}>Échap pour fermer</span>
        </footer>
      </section>
    </div>
  );
}
