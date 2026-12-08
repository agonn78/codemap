import { EditorView } from "@codemirror/view";

/**
 * Shared read-only editor theme: used by the side viewer and the map card.
 * Colours come from CSS custom properties so the editor follows
 * `data-theme` without recreating the CodeMirror view.
 */
export const editorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      color: "var(--text-soft)",
      backgroundColor: "transparent",
      fontSize: "var(--code-font-size, 13px)",
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily: 'var(--code-font-family, "Cascadia Mono", "SFMono-Regular", Consolas, monospace)',
      lineHeight: "var(--code-line-height, 1.65)",
      fontVariantLigatures: "var(--code-font-ligatures, contextual)",
    },
    ".cm-content": { padding: "10px 0", caretColor: "transparent" },
    ".cm-line": { padding: "0 14px 0 8px" },
    ".cm-gutters": {
      backgroundColor: "var(--surface-code)",
      color: "var(--muted)",
      border: "none",
      paddingLeft: "4px",
    },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "30px" },
    ".cm-activeLine": { backgroundColor: "var(--cm-selection)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--cm-selection)" },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
      backgroundColor: "var(--cm-selection)",
    },
    ".cm-panels": { backgroundColor: "var(--surface-2)", color: "var(--text-secondary)" },
    ".cm-panels input": { color: "var(--text)", backgroundColor: "var(--surface-input)" },
    ".cm-panels .cm-textfield": {
      color: "var(--text)",
      backgroundColor: "var(--surface-input)",
      border: "1px solid var(--border-strong)",
    },
    ".cm-panels .cm-button": {
      color: "var(--text)",
      backgroundColor: "var(--surface-3)",
      backgroundImage: "none",
      border: "1px solid var(--border-strong)",
    },
    ".cm-searchMatch": { backgroundColor: "var(--cm-match)" },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "var(--cm-selection-strong)",
    },
    "&.cm-focused": { outline: "none" },
  },
  { dark: true },
);
