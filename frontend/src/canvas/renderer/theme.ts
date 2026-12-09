import type { FileKind, GitFileStatus, MapColorMode, ResolvedTheme } from "../../types";

/**
 * Colours owned by the PixiJS scene. Kept separate from CSS so the canvas can
 * repaint without recomputing the treemap layout when the UI theme changes.
 */
export interface CanvasPalette {
  readonly background: number;
  readonly gridMinor: number;
  readonly gridMajor: number;
  readonly gridMinorAlpha: number;
  readonly gridMajorAlpha: number;
  readonly labelPrimary: number;
  readonly labelSecondary: number;
  readonly labelStroke: number;
  readonly accent: number;
  readonly hoverOutline: number;
  readonly selectionHalo: number;
  readonly fileAlpha: number;
  readonly folderFillAlpha: number;
  readonly folderHeaderAlpha: number;
  readonly folderOutlineAlpha: number;
  readonly folderHeaderOutlineAlpha: number;
  readonly folderScreenFillAlpha: number;
  readonly folderScreenStrokeFar: number;
  readonly folderScreenStrokeMid: number;
  readonly folderScreenStrokeNear: number;
}

export const DARK_CANVAS_PALETTE: CanvasPalette = {
  background: 0x080b11,
  gridMinor: 0x18212e,
  gridMajor: 0x243348,
  gridMinorAlpha: 0.3,
  gridMajorAlpha: 0.52,
  labelPrimary: 0xe8eff9,
  labelSecondary: 0x8d9db1,
  labelStroke: 0x080b11,
  accent: 0x8db8ff,
  hoverOutline: 0xa8c0dc,
  selectionHalo: 0x0d141f,
  fileAlpha: 0.66,
  folderFillAlpha: 0.045,
  folderHeaderAlpha: 0.24,
  folderOutlineAlpha: 0.32,
  folderHeaderOutlineAlpha: 0.5,
  folderScreenFillAlpha: 0.065,
  folderScreenStrokeFar: 0.62,
  folderScreenStrokeMid: 0.32,
  folderScreenStrokeNear: 0.22,
};

/**
 * Light canvas: the same file hues stay readable thanks to denser fills and
 * darker labels; the grid and folder outlines get stronger contrast.
 */
export const LIGHT_CANVAS_PALETTE: CanvasPalette = {
  background: 0xf2f5f9,
  gridMinor: 0xdfe5ee,
  gridMajor: 0xc7d2e0,
  gridMinorAlpha: 0.7,
  gridMajorAlpha: 0.9,
  labelPrimary: 0x1c2635,
  labelSecondary: 0x5b6a7d,
  labelStroke: 0xf4f6fa,
  accent: 0x2f6fd0,
  hoverOutline: 0x35507a,
  selectionHalo: 0xf4f6fa,
  fileAlpha: 0.74,
  folderFillAlpha: 0.055,
  folderHeaderAlpha: 0.24,
  folderOutlineAlpha: 0.42,
  folderHeaderOutlineAlpha: 0.48,
  folderScreenFillAlpha: 0.05,
  folderScreenStrokeFar: 0.55,
  folderScreenStrokeMid: 0.45,
  folderScreenStrokeNear: 0.38,
};

export function canvasPalette(theme: ResolvedTheme): CanvasPalette {
  return theme === "light" ? LIGHT_CANVAS_PALETTE : DARK_CANVAS_PALETTE;
}

/* Historical dark constants kept for callers that need a single colour. */
export const CANVAS_BACKGROUND = DARK_CANVAS_PALETTE.background;
export const GRID_MINOR = DARK_CANVAS_PALETTE.gridMinor;
export const GRID_MAJOR = DARK_CANVAS_PALETTE.gridMajor;
export const LABEL_PRIMARY = DARK_CANVAS_PALETTE.labelPrimary;
export const LABEL_SECONDARY = DARK_CANVAS_PALETTE.labelSecondary;
export const ACCENT = DARK_CANVAS_PALETTE.accent;

export const FILE_COLORS: Readonly<Record<FileKind, number>> = {
  typescript: 0x5c9df2,
  javascript: 0xdec05c,
  go: 0x4fc0cf,
  python: 0x5b8fd6,
  php: 0x9382dd,
  csharp: 0x6cc08a,
  java: 0xd09262,
  rust: 0xc27b5e,
  c: 0x8499ae,
  cpp: 0x96aac4,
  json: 0xd2aa55,
  yaml: 0xdb9064,
  markdown: 0x91a6bb,
  sql: 0xca7fba,
  powershell: 0x64a6dd,
  css: 0x9f84dd,
  html: 0xdb8069,
  terraform: 0xa08ee0,
  shell: 0x7db283,
  other: 0x758192,
};

export const FILE_KIND_LABELS: Readonly<Record<FileKind, string>> = {
  typescript: "TypeScript",
  javascript: "JavaScript",
  go: "Go",
  python: "Python",
  php: "PHP",
  csharp: "C#",
  java: "Java",
  rust: "Rust",
  c: "C",
  cpp: "C++",
  json: "JSON",
  yaml: "YAML",
  markdown: "Markdown",
  sql: "SQL",
  powershell: "PowerShell",
  css: "CSS",
  html: "HTML",
  terraform: "Terraform",
  shell: "Shell",
  other: "Autre",
};

export const MAP_COLOR_MODES: readonly MapColorMode[] = ["language", "size", "age", "git"];

export const MAP_COLOR_MODE_LABELS: Readonly<Record<MapColorMode, string>> = {
  language: "Langage",
  size: "Taille",
  age: "Âge",
  git: "Git",
};

export const GIT_STATUS_LABELS: Readonly<Record<GitFileStatus, string>> = {
  modified: "Modifié",
  added: "Ajouté",
  deleted: "Supprimé",
  renamed: "Renommé",
  untracked: "Non suivi",
  conflict: "Conflit",
  clean: "Propre",
};

export const GIT_STATUS_COLORS: Readonly<Record<GitFileStatus, number>> = {
  modified: 0xdda33f,
  added: 0x5fb87a,
  deleted: 0xd06161,
  renamed: 0xa78bdc,
  untracked: 0x5aa9c9,
  conflict: 0xe5654b,
  clean: 0x6f8f7a,
};

const GIT_STATUS_RANK: Readonly<Record<GitFileStatus, number>> = {
  conflict: 0,
  deleted: 1,
  modified: 2,
  added: 3,
  renamed: 4,
  untracked: 5,
  clean: 6,
};

/** Six geometric size bands, small to large (1 Kio, then ×8 each time). */
export const SIZE_COLORS = [
  0x56779c,
  0x4f9bb5,
  0x5bb99a,
  0x9ac46a,
  0xd9b45a,
  0xe08a4f,
] as const;

export const SIZE_BAND_LABELS = [
  "< 1 Ko",
  "1–8 Ko",
  "8–64 Ko",
  "64–512 Ko",
  "512 Ko–4 Mo",
  "> 4 Mo",
] as const;

const SIZE_BREAKPOINTS = [
  1_024,
  8 * 1_024,
  64 * 1_024,
  512 * 1_024,
  4 * 1_024 * 1_024,
] as const;

/** Sequential age scale, recent (warm) to old (cold). */
export const AGE_COLORS = [
  0xe8c46a,
  0xd9a95c,
  0xc28c56,
  0xa4735a,
  0x7f6070,
  0x5d526e,
  0x454b5e,
] as const;

export const AGE_BAND_LABELS = [
  "≤ 1 jour",
  "≤ 7 jours",
  "≤ 30 jours",
  "≤ 90 jours",
  "≤ 1 an",
  "≤ 3 ans",
  "> 3 ans",
] as const;

export const MISSING_DATE_COLOR = 0x46505f;

const AGE_BREAKPOINTS_DAYS = [1, 7, 30, 90, 365, 1_095] as const;

const FOLDER_PALETTE = [
  0x5f86b8,
  0x5f9b8f,
  0x8a7fb8,
  0xb08a5f,
  0x6e91a8,
  0x9a6f83,
  0x718f6f,
  0x7d84a8,
];

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function folderAccent(path: string): number {
  return FOLDER_PALETTE[hashString(path) % FOLDER_PALETTE.length] ?? 0x6e8299;
}

export function folderAccentCss(path: string): string {
  return colorCss(folderAccent(path));
}

export function fileKindCss(kind: FileKind): string {
  return colorCss(FILE_COLORS[kind]);
}

export function colorCss(color: number): string {
  return "#" + (color >>> 0).toString(16).padStart(6, "0").slice(-6);
}

export interface FileColorInput {
  readonly kind: FileKind;
  readonly size: number;
  readonly modifiedAt?: string;
}

export interface FolderColorInput {
  readonly id: string;
  readonly totalBytes?: number;
  readonly modifiedAt?: string;
}

/** Band index for the log-ish size scale (0 = smallest). */
export function sizeColorIndex(size: number): number {
  if (Number.isNaN(size) || size <= 0) return 0;
  if (!Number.isFinite(size)) return SIZE_COLORS.length - 1;
  for (let index = 0; index < SIZE_BREAKPOINTS.length; index += 1) {
    const limit = SIZE_BREAKPOINTS[index];
    if (limit !== undefined && size < limit) return index;
  }
  return SIZE_COLORS.length - 1;
}

export function sizeColor(size: number): number {
  return SIZE_COLORS[sizeColorIndex(size)] ?? SIZE_COLORS[0];
}

/** Age in days; `null` for a missing or invalid date. Future dates clamp to 0. */
export function ageDays(
  modifiedAt: string | undefined | null,
  nowMs: number = Date.now(),
): number | null {
  if (!modifiedAt || !Number.isFinite(nowMs)) return null;
  const timestamp = Date.parse(modifiedAt);
  if (!Number.isFinite(timestamp)) return null;
  const days = (nowMs - timestamp) / 86_400_000;
  if (!Number.isFinite(days)) return null;
  return Math.max(0, days);
}

/** Band index for the age scale (0 = newest). */
export function ageColorIndex(days: number): number {
  if (!Number.isFinite(days) || days <= 0) return 0;
  for (let index = 0; index < AGE_BREAKPOINTS_DAYS.length; index += 1) {
    const limit = AGE_BREAKPOINTS_DAYS[index];
    if (limit !== undefined && days <= limit) return index;
  }
  return AGE_COLORS.length - 1;
}

export function ageColor(
  modifiedAt: string | undefined | null,
  nowMs: number = Date.now(),
): number {
  const days = ageDays(modifiedAt, nowMs);
  if (days === null) return MISSING_DATE_COLOR;
  return AGE_COLORS[ageColorIndex(days)] ?? MISSING_DATE_COLOR;
}

export function gitStatusColor(status: GitFileStatus): number {
  return GIT_STATUS_COLORS[status];
}

/** Most severe status in a collection; `undefined` when none is provided. */
export function worstGitStatus(
  statuses: Iterable<GitFileStatus | undefined | null>,
): GitFileStatus | undefined {
  let worst: GitFileStatus | undefined;
  let worstRank = Number.POSITIVE_INFINITY;
  for (const status of statuses) {
    if (!status) continue;
    const rank = GIT_STATUS_RANK[status];
    if (rank < worstRank) {
      worst = status;
      worstRank = rank;
    }
  }
  return worst;
}

export function fileColor(
  mode: MapColorMode,
  file: FileColorInput,
  gitStatus?: GitFileStatus,
): number {
  switch (mode) {
    case "language":
      return FILE_COLORS[file.kind] ?? FILE_COLORS.other;
    case "size":
      return sizeColor(file.size);
    case "age":
      return ageColor(file.modifiedAt);
    case "git":
      return gitStatus ? GIT_STATUS_COLORS[gitStatus] : FILE_COLORS[file.kind] ?? FILE_COLORS.other;
  }
}

export function folderColor(
  mode: MapColorMode,
  folder: FolderColorInput,
  gitStatus?: GitFileStatus,
): number {
  switch (mode) {
    case "language":
      return folderAccent(folder.id);
    case "size":
      return sizeColor(folder.totalBytes ?? 0);
    case "age":
      return ageColor(folder.modifiedAt);
    case "git":
      return gitStatus ? GIT_STATUS_COLORS[gitStatus] : folderAccent(folder.id);
  }
}

export interface ColorLegendEntry {
  readonly key: string;
  readonly label: string;
  readonly color: number;
}

const FILE_KIND_ENTRIES = Object.entries(FILE_KIND_LABELS) as ReadonlyArray<
  readonly [FileKind, string]
>;

const LANGUAGE_LEGEND: readonly ColorLegendEntry[] = FILE_KIND_ENTRIES.map(
  ([kind, label]) => ({ key: kind, label, color: FILE_COLORS[kind] }),
);

const SIZE_LEGEND: readonly ColorLegendEntry[] = SIZE_BAND_LABELS.map((label, index) => ({
  key: "size-" + index,
  label,
  color: SIZE_COLORS[index] ?? SIZE_COLORS[0],
}));

const AGE_LEGEND: readonly ColorLegendEntry[] = [
  ...AGE_BAND_LABELS.map((label, index) => ({
    key: "age-" + index,
    label,
    color: AGE_COLORS[index] ?? MISSING_DATE_COLOR,
  })),
  { key: "unknown", label: "Date inconnue", color: MISSING_DATE_COLOR },
];

const GIT_STATUS_ENTRIES = Object.entries(GIT_STATUS_LABELS) as ReadonlyArray<
  readonly [GitFileStatus, string]
>;

const GIT_LEGEND: readonly ColorLegendEntry[] = GIT_STATUS_ENTRIES.map(([status, label]) => ({
  key: status,
  label,
  color: GIT_STATUS_COLORS[status],
}));

export function colorLegend(mode: MapColorMode): readonly ColorLegendEntry[] {
  switch (mode) {
    case "language":
      return LANGUAGE_LEGEND;
    case "size":
      return SIZE_LEGEND;
    case "age":
      return AGE_LEGEND;
    case "git":
      return GIT_LEGEND;
  }
}
