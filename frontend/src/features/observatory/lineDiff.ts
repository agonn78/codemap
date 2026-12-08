import { Chunk } from "@codemirror/merge";
import { Text } from "@codemirror/state";

export interface LineDiffStats {
  readonly added: number;
  readonly deleted: number;
  readonly chunks: number;
}

/**
 * Line-level statistics for a pair of documents. Chunk.build is the same
 * line diff used by MergeView, so counts stay consistent with the rendered
 * diff.
 */
export function lineDiffStats(before: string, after: string): LineDiffStats {
  if (before === after) return { added: 0, deleted: 0, chunks: 0 };
  if (before === "") {
    const added = documentLineCount(after);
    return { added, deleted: 0, chunks: added > 0 ? 1 : 0 };
  }
  if (after === "") {
    const deleted = documentLineCount(before);
    return { added: 0, deleted, chunks: deleted > 0 ? 1 : 0 };
  }
  const a = Text.of(before.split("\n"));
  const b = Text.of(after.split("\n"));
  const chunks = Chunk.build(a, b, { timeout: 1_500, scanLimit: 4_000 });
  let added = 0;
  let deleted = 0;
  for (const chunk of chunks) {
    deleted += lineRange(a, chunk.fromA, chunk.toA);
    added += lineRange(b, chunk.fromB, chunk.toB);
  }
  return { added, deleted, chunks: chunks.length };
}

/** Counts added/deleted lines in a unified diff, ignoring file headers. */
export function countPatchLines(patch: string): { added: number; deleted: number } {
  let added = 0;
  let deleted = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) added += 1;
    else if (line.startsWith("-")) deleted += 1;
  }
  return { added, deleted };
}

export function truncateDocument(
  value: string,
  maxBytes: number,
): { text: string; truncated: boolean } {
  if (value.length <= maxBytes) return { text: value, truncated: false };
  return { text: value.slice(0, maxBytes), truncated: true };
}

function documentLineCount(value: string): number {
  if (value === "") return 0;
  const lines = value.split("\n");
  return lines.length - (value.endsWith("\n") ? 1 : 0);
}

function lineRange(text: Text, from: number, to: number): number {
  if (to <= from) return 0;
  const start = text.lineAt(Math.min(from, text.length)).number;
  const end = text.lineAt(Math.min(Math.max(from, to - 1), text.length)).number;
  return Math.max(1, end - start + 1);
}