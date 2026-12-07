import { HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/**
 * Syntax palette shared by the reading card. Colours are CSS custom
 * properties (`--tok-*`) so the same view can switch between dark and light
 * without rebuilding its extensions.
 */
export const darkCodeHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--tok-keyword)" },
  { tag: [tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: "var(--tok-keyword)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--tok-string)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--tok-comment)", fontStyle: "italic" },
  { tag: [tags.number, tags.integer, tags.float], color: "var(--tok-number)" },
  { tag: [tags.bool, tags.null, tags.atom], color: "var(--tok-atom)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--tok-function)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--tok-type)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--tok-property)" },
  { tag: [tags.definition(tags.variableName), tags.local(tags.variableName)], color: "var(--tok-variable)" },
  { tag: tags.variableName, color: "var(--tok-variable)" },
  { tag: [tags.operator, tags.derefOperator], color: "var(--tok-operator)" },
  { tag: [tags.punctuation, tags.bracket, tags.separator], color: "var(--tok-punctuation)" },
  { tag: [tags.meta, tags.annotation, tags.processingInstruction], color: "var(--tok-meta)" },
  { tag: [tags.tagName, tags.heading], color: "var(--tok-type)" },
  { tag: tags.link, color: "var(--tok-link)", textDecoration: "underline" },
  { tag: tags.invalid, color: "var(--tok-invalid)", textDecoration: "underline wavy" },
]);
