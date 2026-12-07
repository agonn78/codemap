import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CodeMapDataset } from "../types";
import type { ReadingWindowSummary } from "../canvas/code/readingWindowManager";
import { demoCodeFor } from "../features/demo/demoCode";
import { fetchFileContent } from "../services/api";
import { EditorState } from "@codemirror/state";
import { EditorView, drawSelection, keymap, lineNumbers } from "@codemirror/view";
import {
  highlightSelectionMatches,
  search,
  searchKeymap,
} from "@codemirror/search";
import { syntaxHighlighting } from "@codemirror/language";
import {
  MergeView,
  goToNextChunk,
  goToPreviousChunk,
} from "@codemirror/merge";
import { languageExtension } from "../canvas/code/languages";
import { editorTheme } from "../canvas/code/editorTheme";
import { darkCodeHighlightStyle } from "../canvas/code/highlightStyle";
import { CloseIcon } from "./icons";
import { useDialogFocus } from "../hooks/useDialogFocus";
import dialogStyles from "./Dialog.module.css";
import styles from "./CompareDialog.module.css";

const COMPARE_BYTES = 512 * 1024;

interface CompareDocument {
  readonly text: string;
  readonly truncated: boolean;
}

export interface CompareDialogProps {
  readonly open: boolean;
  readonly windows: readonly ReadingWindowSummary[];
  readonly initialLeftId: string | null;
  readonly dataset: CodeMapDataset | null;
  readonly onClose: () => void;
}

function extensionsFor(dataset: CodeMapDataset, fileId: string) {
  const node = dataset.byId.get(fileId);
  const language =
    node && node.type === "file" ? languageExtension(node) : [];
  return [
    lineNumbers(),
    drawSelection(),
    highlightSelectionMatches(),
    search({ top: true }),
    keymap.of([...searchKeymap]),
    syntaxHighlighting(darkCodeHighlightStyle, { fallback: true }),
    EditorState.tabSize.of(2),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.contentAttributes.of({
      "aria-label": node?.path ?? "Fichier",
      "aria-readonly": "true",
    }),
    editorTheme,
    language,
  ];
}

async function readDocument(
  dataset: CodeMapDataset,
  fileId: string,
): Promise<CompareDocument> {
  if (dataset.source === "demo") {
    const node = dataset.byId.get(fileId);
    return {
      text: node && node.type === "file" ? demoCodeFor(node) : "",
      truncated: false,
    };
  }
  const response = await fetchFileContent(fileId, 0, COMPARE_BYTES);
  if (response.binary) {
    throw new Error("Fichier binaire : comparaison impossible.");
  }
  return { text: response.content, truncated: response.truncated === true };
}

export function CompareDialog(props: CompareDialogProps): ReactNode {
  const dialogRef = useRef<HTMLElement | null>(null);
  const diffRef = useRef<HTMLDivElement | null>(null);
  const mergeRef = useRef<MergeView | null>(null);
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [left, setLeft] = useState<CompareDocument | null>(null);
  const [right, setRight] = useState<CompareDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chunkCount, setChunkCount] = useState(0);
  const [cursor, setCursor] = useState(0);

  useDialogFocus(props.open, dialogRef, props.onClose);

  const windowKey = useMemo(
    () => props.windows.map((window) => window.id).join("|"),
    [props.windows],
  );

  useEffect(() => {
    if (!props.open) return;
    const available = props.windows;
    if (available.length === 0) {
      setLeftId("");
      setRightId("");
      return;
    }
    const preferred = available.find((window) => window.id === props.initialLeftId);
    const nextLeft = preferred ?? available[0];
    const nextRight =
      available.find((window) => window.id !== nextLeft?.id) ?? nextLeft;
    setLeftId(nextLeft?.id ?? "");
    setRightId(nextRight?.id ?? "");
    setCursor(0);
  }, [props.open, props.initialLeftId, windowKey, props.windows]);

  useEffect(() => {
    if (!props.open) return;
    if (!leftId || !rightId) {
      setLeft(null);
      setRight(null);
      setChunkCount(0);
      return;
    }
    if (!props.dataset) {
      setError("Carte indisponible.");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setLeft(null);
    setRight(null);
    setChunkCount(0);
    setCursor(0);
    Promise.all([
      readDocument(props.dataset, leftId),
      readDocument(props.dataset, rightId),
    ])
      .then(([leftDocument, rightDocument]) => {
        if (cancelled) return;
        setLeft(leftDocument);
        setRight(rightDocument);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error ? loadError.message : "Comparaison impossible.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.open, props.dataset, leftId, rightId]);

  useEffect(() => {
    const host = diffRef.current;
    if (!props.open || !host || !left || !right || !props.dataset) return;
    host.replaceChildren();
    let view: MergeView | null = null;
    try {
      view = new MergeView({
        a: {
          doc: left.text,
          extensions: extensionsFor(props.dataset, leftId),
        },
        b: {
          doc: right.text,
          extensions: extensionsFor(props.dataset, rightId),
        },
        parent: host,
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: { margin: 4, minSize: 6 },
        diffConfig: { timeout: 1_500, scanLimit: 2_000 },
      });
      mergeRef.current = view;
      view.dom.tabIndex = 0;
      view.dom.setAttribute("role", "region");
      view.dom.setAttribute("aria-label", "Diff ligne à ligne");
      setChunkCount(view.chunks.length);
    } catch {
      setError("Ces deux fichiers ne peuvent pas être comparés.");
    }
    return () => {
      mergeRef.current = null;
      view?.destroy();
      host.replaceChildren();
    };
  }, [props.open, props.dataset, left, right, leftId, rightId]);

  if (!props.open) return null;

  const leftWindow = props.windows.find((window) => window.id === leftId) ?? null;
  const rightWindow = props.windows.find((window) => window.id === rightId) ?? null;
  const notEnoughWindows = props.windows.length < 2;
  const bothTruncated = left?.truncated || right?.truncated;

  const navigateChunk = (direction: 1 | -1): void => {
    const view = mergeRef.current;
    if (!view || view.chunks.length === 0) return;
    const editor = view.b;
    editor.focus();
    const handled =
      direction > 0 ? goToNextChunk(editor) : goToPreviousChunk(editor);
    if (!handled) {
      const next = Math.min(
        view.chunks.length - 1,
        Math.max(0, cursor + direction),
      );
      setCursor(next);
      const chunk = view.chunks[next];
      if (chunk) editor.dispatch({ effects: EditorView.scrollIntoView(chunk.fromB, { y: "center" }) });
      return;
    }
    setCursor((value) => {
      if (direction > 0) return Math.min(view.chunks.length - 1, value + 1);
      return Math.max(0, value - 1);
    });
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
        className={dialogStyles.dialog + " " + dialogStyles.compare + " " + styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-title"
      >
        <header className={dialogStyles.header}>
          <div>
            <span className={dialogStyles.eyebrow}>Comparaison</span>
            <h2 className={dialogStyles.title} id="compare-title">
              Diff ligne à ligne
            </h2>
          </div>
          <button type="button" className={dialogStyles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>

        {notEnoughWindows ? (
          <div className={styles.empty}>
            <p>Ouvrez au moins deux fichiers dans des fenêtres de lecture pour lancer une comparaison.</p>
            <button type="button" className={styles.done} onClick={props.onClose}>
              Fermer
            </button>
          </div>
        ) : (
          <>
            <div className={styles.toolbar}>
              <label className={styles.picker}>
                <span>Original</span>
                <select
                  value={leftId}
                  data-autofocus
                  onChange={(event) => setLeftId(event.target.value)}
                >
                  {props.windows.map((window) => (
                    <option key={window.id} value={window.id} disabled={window.id === rightId}>
                      {window.path}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={styles.swap}
                title="Inverser l'original et la comparaison"
                aria-label="Inverser les deux fichiers"
                onClick={() => {
                  setLeftId(rightId);
                  setRightId(leftId);
                }}
              >
                ⇄
              </button>
              <label className={styles.picker}>
                <span>Comparé</span>
                <select value={rightId} onChange={(event) => setRightId(event.target.value)}>
                  {props.windows.map((window) => (
                    <option key={window.id} value={window.id} disabled={window.id === leftId}>
                      {window.path}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.changes}>
                <span>
                  {chunkCount === 0
                    ? "Aucun changement"
                    : chunkCount + (chunkCount > 1 ? " changements" : " changement")}
                </span>
                <button
                  type="button"
                  onClick={() => navigateChunk(-1)}
                  disabled={chunkCount === 0}
                  title="Changement précédent"
                  aria-label="Changement précédent"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => navigateChunk(1)}
                  disabled={chunkCount === 0}
                  title="Changement suivant"
                  aria-label="Changement suivant"
                >
                  ↓
                </button>
              </div>
            </div>

            <div className={styles.names} aria-hidden="true">
              <span>{leftWindow?.path ?? "—"}</span>
              <span>{rightWindow?.path ?? "—"}</span>
            </div>

            <div className={styles.body}>
              {loading ? <p className={styles.state}>Lecture des deux fichiers…</p> : null}
              {error ? <p className={styles.error}>{error}</p> : null}
              {bothTruncated ? (
                <p className={styles.notice}>
                  Comparaison limitée aux 512 premiers Kio de chaque fichier.
                </p>
              ) : null}
              <div className={styles.diff} ref={diffRef} data-testid="compare-diff" />
            </div>
          </>
        )}
      </section>
    </div>
  );
}