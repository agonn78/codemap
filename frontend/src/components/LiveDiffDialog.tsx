import { useEffect, useRef, type ReactNode } from "react";
import type { LiveEvent } from "../features/observatory/types";
import { EditorState } from "@codemirror/state";
import { EditorView, drawSelection, lineNumbers } from "@codemirror/view";
import { MergeView } from "@codemirror/merge";
import { editorTheme } from "../canvas/code/editorTheme";
import { CloseIcon } from "./icons";
import { useDialogFocus } from "../hooks/useDialogFocus";
import dialogStyles from "./Dialog.module.css";
import styles from "./LiveDiffDialog.module.css";

export interface LiveDiffDialogProps {
  readonly event: LiveEvent | null;
  readonly onClose: () => void;
}

function extensions(label: string) {
  return [
    lineNumbers(),
    drawSelection(),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.contentAttributes.of({ "aria-label": label, "aria-readonly": "true" }),
    editorTheme,
  ];
}

function patchClass(line: string): string {
  if (line.startsWith("+++") || line.startsWith("---")) return styles.patchHeader ?? "";
  if (line.startsWith("@@")) return styles.patchHunk ?? "";
  if (line.startsWith("+")) return styles.patchAdded ?? "";
  if (line.startsWith("-")) return styles.patchDeleted ?? "";
  return "";
}

export function LiveDiffDialog(props: LiveDiffDialogProps): ReactNode {
  const dialogRef = useRef<HTMLElement | null>(null);
  const diffRef = useRef<HTMLDivElement | null>(null);
  const mergeRef = useRef<MergeView | null>(null);
  useDialogFocus(Boolean(props.event), dialogRef, props.onClose);

  useEffect(() => {
    const host = diffRef.current;
    const event = props.event;
    if (!host || !event || event.before === null || event.after === null) return;
    host.replaceChildren();
    let view: MergeView | null = null;
    try {
      view = new MergeView({
        a: { doc: event.before, extensions: extensions("Avant · " + event.path) },
        b: { doc: event.after, extensions: extensions("Après · " + event.path) },
        parent: host,
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: { margin: 4, minSize: 6 },
        diffConfig: { timeout: 1_500, scanLimit: 2_000 },
      });
      view.dom.tabIndex = 0;
      view.dom.setAttribute("role", "region");
      view.dom.setAttribute("aria-label", "Diff live");
      mergeRef.current = view;
    } catch {
      host.textContent = "Ce diff ne peut pas être affiché.";
    }
    return () => {
      mergeRef.current = null;
      view?.destroy();
      host.replaceChildren();
    };
  }, [props.event]);

  if (!props.event) return null;
  const event = props.event;
  const time = new Date(event.at).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const hasMerge = event.before !== null && event.after !== null;

  return (
    <div
      className={dialogStyles.overlay}
      onPointerDown={(pointer) => {
        if (pointer.target === pointer.currentTarget) props.onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={dialogStyles.dialog + " " + dialogStyles.compare + " " + styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="live-diff-title"
      >
        <header className={dialogStyles.header}>
          <div>
            <span className={dialogStyles.eyebrow}>AI Live Observatory</span>
            <h2 className={dialogStyles.title} id="live-diff-title">
              <span className={styles.swatch} style={{ backgroundColor: event.agentColor }} />
              {event.name}
            </h2>
            <span className={styles.subtitle}>
              {event.path} · {event.agentName} · {time}
            </span>
          </div>
          <button type="button" className={dialogStyles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>

        <div className={styles.summary}>
          <span>
            {event.kind === "created"
              ? "Fichier créé"
              : event.kind === "deleted"
                ? "Fichier supprimé"
                : event.kind === "baseline"
                  ? "Première capture"
                  : "Fichier modifié"}
          </span>
          {event.added > 0 ? <span className={styles.added}>+{event.added} lignes</span> : null}
          {event.deleted > 0 ? <span className={styles.deleted}>−{event.deleted} lignes</span> : null}
          {event.truncated ? <span className={styles.truncated}>contenu tronqué</span> : null}
        </div>

        <div className={styles.body}>
          {hasMerge ? <div ref={diffRef} className={styles.diff} /> : null}
          {!hasMerge && event.patch ? (
            <pre className={styles.patch} aria-label="Diff unifié">
              {event.patch.split("\n").map((line, index) => (
                <span key={index} className={patchClass(line)}>
                  {line || " "}
                  {"\n"}
                </span>
              ))}
            </pre>
          ) : null}
          {!hasMerge && !event.patch ? (
            <div className={styles.empty}>
              <strong>Première capture de ce fichier.</strong>
              <span>
                Le contenu actuel est enregistré. Les prochaines modifications afficheront un diff
                ligne à ligne.
              </span>
              {event.after ? <pre className={styles.preview}>{event.after.slice(0, 4_000)}</pre> : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
