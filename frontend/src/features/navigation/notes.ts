const NOTES_KEY = "codemap.notes";
const MAX_NOTE_LENGTH = 4_000;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function noteKey(projectId: string, nodeId: string): string {
  return projectId + ":" + nodeId;
}

function readAll(): Record<string, string> {
  const store = storage();
  if (!store) return {};
  try {
    const parsed = JSON.parse(store.getItem(NOTES_KEY) ?? "{}") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value !== "") result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function sanitizeNote(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.slice(0, MAX_NOTE_LENGTH);
}

export function getNote(projectId: string, nodeId: string): string {
  return readAll()[noteKey(projectId, nodeId)] ?? "";
}

export function saveNote(projectId: string, nodeId: string, value: string): void {
  const store = storage();
  if (!store) return;
  const notes = readAll();
  const key = noteKey(projectId, nodeId);
  const note = sanitizeNote(value).trim();
  if (note === "") delete notes[key];
  else notes[key] = note;
  store.setItem(NOTES_KEY, JSON.stringify(notes));
}
