export type CodeFontId =
  | "system"
  | "sf-mono"
  | "cascadia"
  | "jetbrains"
  | "fira"
  | "plex"
  | "menlo"
  | "consolas"
  | "custom";

export interface CodeTypography {
  readonly fontId: CodeFontId;
  readonly customFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly ligatures: boolean;
}

export interface CodeFontOption {
  readonly id: CodeFontId;
  readonly label: string;
  readonly stack: string;
}

const SYSTEM_STACK =
  '"SFMono-Regular", "Cascadia Mono", Consolas, "Liberation Mono", monospace';

export const CODE_FONT_OPTIONS: readonly CodeFontOption[] = [
  { id: "system", label: "Système (mono)", stack: SYSTEM_STACK },
  { id: "sf-mono", label: "SF Mono", stack: '"SF Mono", SFMono-Regular, ui-monospace, Menlo, monospace' },
  { id: "cascadia", label: "Cascadia Code", stack: '"Cascadia Code", "Cascadia Mono", Consolas, monospace' },
  { id: "jetbrains", label: "JetBrains Mono", stack: '"JetBrains Mono", SFMono-Regular, Consolas, monospace' },
  { id: "fira", label: "Fira Code", stack: '"Fira Code", SFMono-Regular, Consolas, monospace' },
  { id: "plex", label: "IBM Plex Mono", stack: '"IBM Plex Mono", SFMono-Regular, Consolas, monospace' },
  { id: "menlo", label: "Menlo", stack: 'Menlo, Monaco, SFMono-Regular, monospace' },
  { id: "consolas", label: "Consolas", stack: 'Consolas, "Cascadia Mono", monospace' },
  { id: "custom", label: "Personnalisée…", stack: SYSTEM_STACK },
];

export const DEFAULT_CODE_FONT: CodeFontId = "system";
export const DEFAULT_CODE_FONT_CUSTOM = "";
export const DEFAULT_CODE_FONT_SIZE = 13;
export const MIN_CODE_FONT_SIZE = 10;
export const MAX_CODE_FONT_SIZE = 20;
export const DEFAULT_CODE_LINE_HEIGHT = 1.65;
export const MIN_CODE_LINE_HEIGHT = 1.3;
export const MAX_CODE_LINE_HEIGHT = 2;
export const DEFAULT_CODE_LIGATURES = true;

export const DEFAULT_CODE_TYPOGRAPHY: CodeTypography = {
  fontId: DEFAULT_CODE_FONT,
  customFamily: DEFAULT_CODE_FONT_CUSTOM,
  fontSize: DEFAULT_CODE_FONT_SIZE,
  lineHeight: DEFAULT_CODE_LINE_HEIGHT,
  ligatures: DEFAULT_CODE_LIGATURES,
};

function isCodeFontId(value: unknown): value is CodeFontId {
  return CODE_FONT_OPTIONS.some((option) => option.id === value);
}

export function sanitizeCodeFontId(value: unknown): CodeFontId {
  return isCodeFontId(value) ? value : DEFAULT_CODE_FONT;
}

export function sanitizeCustomFontFamily(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_CODE_FONT_CUSTOM;
  return value
    .trim()
    .replace(/[^\p{L}\p{N}\s,'"_-]/gu, "")
    .slice(0, 120);
}

export function sanitizeCodeFontSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_CODE_FONT_SIZE;
  const clamped = Math.min(MAX_CODE_FONT_SIZE, Math.max(MIN_CODE_FONT_SIZE, value));
  return Math.round(clamped * 2) / 2;
}

export function sanitizeCodeLineHeight(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_CODE_LINE_HEIGHT;
  const clamped = Math.min(MAX_CODE_LINE_HEIGHT, Math.max(MIN_CODE_LINE_HEIGHT, value));
  return Math.round(clamped * 100) / 100;
}

export function codeFontStack(fontId: unknown, customFamily: unknown): string {
  const id = sanitizeCodeFontId(fontId);
  if (id === "custom") {
    const custom = sanitizeCustomFontFamily(customFamily);
    return custom ? custom + ", " + SYSTEM_STACK : SYSTEM_STACK;
  }
  return CODE_FONT_OPTIONS.find((option) => option.id === id)?.stack ?? SYSTEM_STACK;
}

export function applyCodeTypography(settings: CodeTypography): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty("--code-font-family", codeFontStack(settings.fontId, settings.customFamily));
  root.style.setProperty("--code-font-size", sanitizeCodeFontSize(settings.fontSize) + "px");
  root.style.setProperty("--code-line-height", String(sanitizeCodeLineHeight(settings.lineHeight)));
  root.style.setProperty(
    "--code-font-ligatures",
    settings.ligatures ? "contextual" : "none",
  );
}
