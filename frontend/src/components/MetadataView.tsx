import { useEffect, useRef, type ReactNode } from "react";
import { json } from "@codemirror/lang-json";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import styles from "./MetadataView.module.css";

export interface MetadataViewProps {
  readonly value: string;
}

const theme = EditorView.theme(
  {
    "&": {
      color: "#b8c5d6",
      backgroundColor: "transparent",
      fontSize: "10.5px",
    },
    ".cm-content": {
      caretColor: "transparent",
      fontFamily: 'var(--code-font-family, "Cascadia Mono", "SFMono-Regular", Consolas, monospace)',
      padding: "8px 0",
    },
    ".cm-line": { padding: "0 10px 0 6px" },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: "#46556b",
      border: "none",
      paddingLeft: "4px",
    },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "22px" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      overflow: "auto",
      maxHeight: "176px",
      fontFamily: 'var(--code-font-family, "Cascadia Mono", "SFMono-Regular", Consolas, monospace)',
    },
  },
  { dark: true },
);

export function MetadataView(props: MetadataViewProps): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      state: EditorState.create({
        doc: props.value,
        extensions: [
          lineNumbers(),
          json(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          EditorState.readOnly.of(true),
          EditorView.lineWrapping,
          theme,
        ],
      }),
      parent: host,
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === props.value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: props.value },
    });
  }, [props.value]);

  return <div className={styles.editor} ref={hostRef} />;
}
