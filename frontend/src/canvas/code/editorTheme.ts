import { EditorView } from "@codemirror/view";

/** Shared read-only editor theme: used by the side viewer and the map card. */
export const editorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      color: "#c3d0df",
      backgroundColor: "transparent",
      fontSize: "12.5px",
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily: '"Cascadia Mono", "SFMono-Regular", Consolas, monospace',
      lineHeight: "1.65",
    },
    ".cm-content": { padding: "10px 0", caretColor: "transparent" },
    ".cm-line": { padding: "0 14px 0 8px" },
    ".cm-gutters": {
      backgroundColor: "#090d13",
      color: "#667a92",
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