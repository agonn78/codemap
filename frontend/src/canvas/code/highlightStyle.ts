import { HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/**
 * Dark palette shared by the reading card. CodeMirror's default highlight
 * style is a light theme and becomes unreadable on the near-black card.
 */
export const darkCodeHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "#c792ea" },
  { tag: [tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: "#c792ea" },
  { tag: [tags.string, tags.special(tags.string)], color: "#a3d18a" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#8296ad", fontStyle: "italic" },
  { tag: [tags.number, tags.integer, tags.float], color: "#d8a36a" },
  { tag: [tags.bool, tags.null, tags.atom], color: "#e0b060" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#6cb6ff" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#e5c07b" },
  { tag: [tags.propertyName, tags.attributeName], color: "#9cc4e4" },
  { tag: [tags.definition(tags.variableName), tags.local(tags.variableName)], color: "#c3d0df" },
  { tag: tags.variableName, color: "#c3d0df" },
  { tag: [tags.operator, tags.derefOperator], color: "#8aa0b8" },
  { tag: [tags.punctuation, tags.bracket, tags.separator], color: "#7f8ea3" },
  { tag: [tags.meta, tags.annotation, tags.processingInstruction], color: "#8a9bb0" },
  { tag: [tags.tagName, tags.heading], color: "#e5c07b" },
  { tag: tags.link, color: "#6cb6ff", textDecoration: "underline" },
  { tag: tags.invalid, color: "#e06c75", textDecoration: "underline wavy" },
]);