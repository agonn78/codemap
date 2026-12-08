import { describe, expect, it } from "vitest";
import { countPatchLines, lineDiffStats, truncateDocument } from "./lineDiff";

describe("lineDiffStats", () => {
  it("counts a replaced line", () => {
    expect(lineDiffStats("a\nb\nc", "a\nB\nc")).toEqual({
      added: 1,
      deleted: 1,
      chunks: 1,
    });
  });

  it("counts insertions and deletions", () => {
    expect(lineDiffStats("a\n", "a\nb\n")).toMatchObject({ added: 1, deleted: 0 });
    expect(lineDiffStats("a\nb\n", "a\n")).toMatchObject({ added: 0, deleted: 1 });
  });

  it("counts a created file as additions", () => {
    expect(lineDiffStats("", "a\nb")).toMatchObject({ added: 2, deleted: 0 });
  });

  it("counts a deleted file as deletions", () => {
    expect(lineDiffStats("a\nb", "")).toMatchObject({ added: 0, deleted: 2 });
  });
});

describe("countPatchLines", () => {
  it("ignores unified diff headers", () => {
    const patch = [
      "--- a/file.ts",
      "+++ b/file.ts",
      "@@ -1,2 +1,3 @@",
      " old",
      "-removed",
      "+added",
      "+also added",
    ].join("\n");
    expect(countPatchLines(patch)).toEqual({ added: 2, deleted: 1 });
  });
});

describe("truncateDocument", () => {
  it("caps large documents", () => {
    expect(truncateDocument("abcdef", 3)).toEqual({ text: "abc", truncated: true });
    expect(truncateDocument("abc", 3)).toEqual({ text: "abc", truncated: false });
  });
});
