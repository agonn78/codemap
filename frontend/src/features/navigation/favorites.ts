const FAVORITES_KEY = "codemap.favorites";
const MAX_FAVORITES = 50;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function sanitizeFavoriteIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item === "" || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
    if (result.length >= MAX_FAVORITES) break;
  }
  return result;
}

export function loadFavoriteIds(): string[] {
  const store = storage();
  if (!store) return [];
  try {
    return sanitizeFavoriteIds(JSON.parse(store.getItem(FAVORITES_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function toggleFavoriteId(id: string, current: readonly string[]): string[] {
  const next = current.includes(id)
    ? current.filter((item) => item !== id)
    : [id, ...current];
  const sanitized = sanitizeFavoriteIds(next);
  storage()?.setItem(FAVORITES_KEY, JSON.stringify(sanitized));
  return sanitized;
}
