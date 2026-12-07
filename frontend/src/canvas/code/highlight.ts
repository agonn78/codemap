import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import type { Language } from "@codemirror/language";

const highlighter = tagHighlighter([
  { tag: tags.keyword, class: "tok-keyword" },
  { tag: [tags.controlKeyword, tags.moduleKeyword], class: "tok-keyword" },
  { tag: [tags.operatorKeyword, tags.definitionKeyword], class: "tok-keyword" },
  { tag: [tags.string, tags.special(tags.string)], class: "tok-string" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], class: "tok-comment" },
  { tag: [tags.number, tags.integer, tags.float], class: "tok-number" },
  { tag: [tags.bool, tags.null, tags.atom], class: "tok-atom" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], class: "tok-function" },
  { tag: [tags.typeName, tags.className, tags.namespace], class: "tok-type" },
  { tag: [tags.propertyName, tags.attributeName], class: "tok-property" },
  { tag: [tags.definition(tags.variableName), tags.local(tags.variableName)], class: "tok-variable" },
  { tag: tags.variableName, class: "tok-variable" },
  { tag: [tags.operator, tags.derefOperator], class: "tok-operator" },
  { tag: [tags.punctuation, tags.bracket, tags.separator], class: "tok-punctuation" },
  { tag: [tags.meta, tags.annotation, tags.processingInstruction], class: "tok-meta" },
  { tag: [tags.tagName, tags.heading], class: "tok-type" },
  { tag: tags.link, class: "tok-link" },
  { tag: tags.emphasis, class: "tok-emphasis" },
  { tag: tags.strong, class: "tok-strong" },
  { tag: [tags.invalid, tags.deleted], class: "tok-invalid" },
]);

/**
 * Produces syntax-highlighted HTML using the exact Lezer parser CodeMirror
 * uses, so the map and the editor agree on tokens without an EditorView.
 */
export function highlightCodeToHtml(code: string, language: Language | null): string {
  if (!language) return escapeHtml(code);
  let tree;
  try {
    tree = language.parser.parse(code);
  } catch {
    return escapeHtml(code);
  }
  let output = "";
  let cursor = 0;
  try {
    highlightTree(tree, highlighter, (from, to, classes) => {
      if (from > cursor) output += escapeHtml(code.slice(cursor, from));
      output += '<span class="' + classes + '">' + escapeHtml(code.slice(from, to)) + "</span>";
      cursor = to;
    });
  } catch {
    return escapeHtml(code);
  }
  if (cursor < code.length) output += escapeHtml(code.slice(cursor));
  return output;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/** Number of display lines in a (possibly capped) text block. */
export function countLines(text: string): number {
  if (text === "") return 0;
  let count = 1;
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) === 10) count++;
  }
  return text.endsWith("\n") ? count - 1 : count;
}

/** Keeps the first `maxLines` lines, dropping a trailing empty line. */
export function sliceLines(text: string, maxLines: number): string {
  if (maxLines <= 0) return "";
  let seen = 0;
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) !== 10) continue;
    seen++;
    if (seen >= maxLines) return text.slice(0, index);
  }
  return text;
}