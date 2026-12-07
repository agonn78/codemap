import { useEffect, useMemo, useRef, type ReactNode } from "react";
import type { Extension } from "@codemirror/state";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, drawSelection, keymap, lineNumbers } from "@codemirror/view";
import {
  StreamLanguage,
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { sql } from "@codemirror/lang-sql";
import { php } from "@codemirror/lang-php";
import { go } from "@codemirror/legacy-modes/mode/go";
import { c, cpp, csharp, java } from "@codemirror/legacy-modes/mode/clike";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import type { FileNode } from "../types";
import styles from "./FileViewer.module.css";

export interface FileViewerProps {
  readonly file: FileNode;
  readonly value: string;
  readonly revealLine?: number;
}

const editorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      color: "#c3d0df",
      backgroundColor: "transparent",
      fontSize: "11px",
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily: '"Cascadia Mono", "SFMono-Regular", Consolas, monospace',
      lineHeight: "1.55",
    },
    ".cm-content": { padding: "10px 0", caretColor: "transparent" },
    ".cm-line": { padding: "0 14px 0 8px" },
    ".cm-gutters": {
      backgroundColor: "#090d13",
      color: "#46566c",
      border: "none",
      paddingLeft: "4px",
    },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "30px" },
    ".cm-activeLine": { backgroundColor: "rgba(138, 180, 255, 0.04)" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(138, 180, 255, 0.06)" },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
      backgroundColor: "rgba(138, 180, 255, 0.22)",
    },
    ".cm-panels": { backgroundColor: "#0c121a", color: "#b8c6d8" },
    ".cm-panels input": { color: "#d8e1ed", backgroundColor: "#0a0f15" },
    ".cm-searchMatch": { backgroundColor: "rgba(201, 162, 74, 0.35)" },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "rgba(138, 180, 255, 0.4)",
    },
    "&.cm-focused": { outline: "none" },
  },
  { dark: true },
);

const languageCompartment = new Compartment();

export function FileViewer(props: FileViewerProps): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const extensions = useMemo(() => languageExtension(props.file), [props.file.language, props.file.extension]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const state = EditorState.create({
      doc: props.value,
      extensions: [
        lineNumbers(),
        drawSelection(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([...searchKeymap]),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        editorTheme,
        languageCompartment.of(extensions),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: languageCompartment.reconfigure(languageExtension(props.file)),
    });
  }, [extensions, props.file]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === props.value) return;
    if (props.value.startsWith(current)) {
      view.dispatch({
        changes: { from: current.length, insert: props.value.slice(current.length) },
      });
    } else {
      view.dispatch({ changes: { from: 0, to: current.length, insert: props.value } });
    }
  }, [props.value]);

  useEffect(() => {
    if (!props.revealLine) return;
    const view = viewRef.current;
    if (!view) return;
    const lineNumber = Math.min(
      Math.max(1, props.revealLine),
      Math.max(1, view.state.doc.lines),
    );
    const position = view.state.doc.line(lineNumber).from;
    view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: "center" }),
    });
    view.focus();
  }, [props.revealLine, props.value]);

  return (
    <div
      className={styles.viewer}
      ref={hostRef}
      aria-label={"Contenu de " + props.file.name}
      translate="no"
    />
  );
}

function languageExtension(file: FileNode): Extension {
  if (file.language === "TypeScript") return javascript({ typescript: true, jsx: file.extension === ".tsx" });
  if (file.language === "JavaScript") return javascript({ jsx: file.extension === ".jsx" });
  if (file.language === "Python") return python();
  if (file.language === "PHP") return php();
  if (file.language === "JSON") return json();
  if (file.language === "HTML") return html();
  if (file.language === "CSS") return css();
  if (file.language === "Markdown") return markdown();
  if (file.language === "SQL") return sql();
  if (file.language === "Go") return StreamLanguage.define(go);
  if (file.language === "C#") return StreamLanguage.define(csharp);
  if (file.language === "Java") return StreamLanguage.define(java);
  if (file.language === "Rust") return StreamLanguage.define(rust);
  if (file.language === "C++") return StreamLanguage.define(cpp);
  if (file.language === "C") return StreamLanguage.define(c);
  if (file.language === "PowerShell") return StreamLanguage.define(powerShell);
  if (file.language === "Shell") return StreamLanguage.define(shell);
  if (file.language === "YAML") return StreamLanguage.define(yaml);
  return [];
}
