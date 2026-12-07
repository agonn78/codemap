import { describe, expect, it } from "vitest";
import type { GitFileStatus, MapColorMode } from "../../types";
import {
  AGE_BAND_LABELS,
  AGE_COLORS,
  FILE_COLORS,
  FILE_KIND_LABELS,
  GIT_STATUS_COLORS,
  GIT_STATUS_LABELS,
  MISSING_DATE_COLOR,
  SIZE_BAND_LABELS,
  SIZE_COLORS,
  ageColor,
  ageColorIndex,
  ageDays,
  colorCss,
  colorLegend,
  fileColor,
  folderAccent,
  folderColor,
  sizeColor,
  sizeColorIndex,
  worstGitStatus,
} from "./theme";

const NOW = Date.parse("2026-06-15T12:00:00Z");
const DAY_MS = 86_400_000;
const isoDaysAgo = (days: number): string => new Date(NOW - days * DAY_MS).toISOString();

describe("language colour mode", () => {
  it("keeps the historical kind palette", () => {
    expect(fileColor("language", { kind: "typescript", size: 42 })).toBe(
      FILE_COLORS.typescript,
    );
    expect(fileColor("language", { kind: "go", size: 42 })).toBe(FILE_COLORS.go);
    expect(fileColor("language", { kind: "other", size: 42 })).toBe(FILE_COLORS.other);
  });

  it("uses the deterministic folder accent", () => {
    expect(folderColor("language", { id: "src/renderer" })).toBe(
      folderAccent("src/renderer"),
    );
    expect(folderColor("language", { id: "src/renderer" })).toBe(
      folderColor("language", { id: "src/renderer" }),
    );
  });
});

describe("size colour mode", () => {
  it("uses six distinct bands ordered from small to large", () => {
    const sizes = [256, 4 * 1_024, 32 * 1_024, 256 * 1_024, 2 * 1_024 * 1_024, 8 * 1_024 * 1_024];
    const indices = sizes.map(sizeColorIndex);
    expect(indices).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(indices).size).toBe(SIZE_COLORS.length);
    expect(new Set(sizes.map(sizeColor)).size).toBe(SIZE_COLORS.length);
  });

  it("clamps invalid or empty sizes to the smallest band", () => {
    expect(sizeColor(0)).toBe(SIZE_COLORS[0]);
    expect(sizeColor(-4)).toBe(SIZE_COLORS[0]);
    expect(sizeColor(Number.NaN)).toBe(SIZE_COLORS[0]);
    expect(sizeColor(Number.POSITIVE_INFINITY)).toBe(SIZE_COLORS[SIZE_COLORS.length - 1]);
  });

  it("drives file and folder colours from their bytes", () => {
    expect(fileColor("size", { kind: "go", size: 9 * 1_024 * 1_024 })).toBe(
      SIZE_COLORS[SIZE_COLORS.length - 1],
    );
    expect(folderColor("size", { id: "src", totalBytes: 9 * 1_024 * 1_024 })).toBe(
      SIZE_COLORS[SIZE_COLORS.length - 1],
    );
  });
});

describe("age colour mode", () => {
  it("moves from warm recent colours to cold old colours", () => {
    expect(ageColor(isoDaysAgo(0), NOW)).toBe(AGE_COLORS[0]);
    expect(ageColor(isoDaysAgo(2), NOW)).toBe(AGE_COLORS[1]);
    expect(ageColor(isoDaysAgo(500), NOW)).toBe(AGE_COLORS[5]);
    expect(ageColor(isoDaysAgo(5_000), NOW)).toBe(AGE_COLORS[6]);
  });

  it("treats future dates as brand new", () => {
    expect(ageDays(isoDaysAgo(-3), NOW)).toBe(0);
    expect(ageColor(isoDaysAgo(-3), NOW)).toBe(AGE_COLORS[0]);
  });

  it("handles missing and invalid dates", () => {
    expect(ageDays(undefined, NOW)).toBeNull();
    expect(ageDays("", NOW)).toBeNull();
    expect(ageDays("not-a-date", NOW)).toBeNull();
    expect(ageColor(undefined, NOW)).toBe(MISSING_DATE_COLOR);
    expect(ageColor("not-a-date", NOW)).toBe(MISSING_DATE_COLOR);
    expect(fileColor("age", { kind: "go", size: 1, modifiedAt: "oops" })).toBe(
      MISSING_DATE_COLOR,
    );
  });

  it("respects the documented band boundaries", () => {
    expect(ageColorIndex(1)).toBe(0);
    expect(ageColorIndex(1.01)).toBe(1);
    expect(ageColorIndex(7)).toBe(1);
    expect(ageColorIndex(7.01)).toBe(2);
    expect(ageColorIndex(366)).toBe(5);
    expect(ageColorIndex(1_096)).toBe(6);
  });

  it("colours folders from their own modification date", () => {
    const recent = new Date(Date.now() - 2 * DAY_MS).toISOString();
    expect(folderColor("age", { id: "src", modifiedAt: recent })).toBe(AGE_COLORS[1]);
  });
});

describe("git colour mode", () => {
  it("maps every git status to its colour", () => {
    for (const status of Object.keys(GIT_STATUS_LABELS) as GitFileStatus[]) {
      expect(fileColor("git", { kind: "go", size: 10 }, status)).toBe(
        GIT_STATUS_COLORS[status],
      );
    }
  });

  it("falls back to the language colour without a status", () => {
    expect(fileColor("git", { kind: "python", size: 10 })).toBe(FILE_COLORS.python);
    expect(folderColor("git", { id: "docs" })).toBe(folderAccent("docs"));
  });

  it("colours folders with an aggregated status", () => {
    expect(folderColor("git", { id: "docs" }, "modified")).toBe(
      GIT_STATUS_COLORS.modified,
    );
  });

  it("keeps the most severe status for folder aggregation", () => {
    expect(worstGitStatus(["clean", "untracked"])).toBe("untracked");
    expect(worstGitStatus(["modified", "conflict"])).toBe("conflict");
    expect(worstGitStatus(["added", "deleted", "modified"])).toBe("deleted");
    expect(worstGitStatus([])).toBeUndefined();
    expect(worstGitStatus([undefined, null])).toBeUndefined();
  });
});

describe("colour legends", () => {
  it("exposes valid entries for every mode", () => {
    const modes: readonly MapColorMode[] = ["language", "size", "age", "git"];
    for (const mode of modes) {
      const entries = colorLegend(mode);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.label.length).toBeGreaterThan(0);
        expect(colorCss(entry.color)).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it("matches the bands and statuses of each mode", () => {
    expect(colorLegend("language").length).toBe(Object.keys(FILE_KIND_LABELS).length);
    expect(colorLegend("size").map((entry) => entry.label)).toEqual([
      ...SIZE_BAND_LABELS,
    ]);
    expect(colorLegend("age").slice(0, AGE_BAND_LABELS.length).map((entry) => entry.label)).toEqual([
      ...AGE_BAND_LABELS,
    ]);
    expect(colorLegend("age").at(-1)?.key).toBe("unknown");
    expect(colorLegend("git").map((entry) => entry.key)).toEqual(
      Object.keys(GIT_STATUS_LABELS),
    );
  });
});
