const RECENT_KEY = "codemap.recentFiles";
const MAX_RECENT = 12;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function sanitizeRecentIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item === "" || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
    if (result.length >= MAX_RECENT) break;
  }
  return result;
}

export function loadRecentIds(): string[] {
  const store = storage();
  if (!store) return [];
  try {
    return sanitizeRecentIds(JSON.parse(store.getItem(RECENT_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function rememberRecentId(id: string): string[] {
  const next = sanitizeRecentIds([id, ...loadRecentIds()]);
  storage()?.setItem(RECENT_KEY, JSON.stringify(next));
  return next;
}
