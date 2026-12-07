import type { FileKind } from "../../types";

export const CANVAS_BACKGROUND = 0x0b0e13;
export const GRID_MINOR = 0x1a2230;
export const GRID_MAJOR = 0x253147;
export const LABEL_PRIMARY = 0xdce4ef;
export const LABEL_SECONDARY = 0x8794a7;
export const ACCENT = 0x8ab4ff;

export const FILE_COLORS: Readonly<Record<FileKind, number>> = {
  typescript: 0x4f8fe8,
  javascript: 0xd9b84a,
  go: 0x4fb6c7,
  python: 0x4b7fbe,
  php: 0x8d7ed6,
  csharp: 0x64b47b,
  java: 0xc98a5e,
  rust: 0xb77b62,
  c: 0x7f93a8,
  cpp: 0x8a9dbb,
  json: 0xc9a24a,
  yaml: 0xd9885c,
  markdown: 0x8fa2b8,
  sql: 0xc47ab5,
  powershell: 0x5e9ed8,
  css: 0x9b7fd4,
  html: 0xd47b65,
  terraform: 0x9b8bd6,
  shell: 0x78a878,
  other: 0x6f7b8d,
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
  return "#" + folderAccent(path).toString(16).padStart(6, "0");
}

export function fileKindCss(kind: FileKind): string {
  return "#" + FILE_COLORS[kind].toString(16).padStart(6, "0");
}
