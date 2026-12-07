export interface ReadingSize {
  readonly width: number;
  readonly height: number;
}

const SIZE_WIDTH_KEY = "codemap.reading.width";
const SIZE_HEIGHT_KEY = "codemap.reading.height";
const SCRIM_KEY = "codemap.reading.scrim";
export const DEFAULT_READING_SCRIM = 0.46;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function sanitizeReadingSize(width: unknown, height: unknown): ReadingSize | null {
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width < 280 || height < 200) return null;
  return { width: Math.round(width), height: Math.round(height) };
}

export function loadReadingSize(): ReadingSize | null {
  const store = storage();
  if (!store) return null;
  const width = Number(store.getItem(SIZE_WIDTH_KEY));
  const height = Number(store.getItem(SIZE_HEIGHT_KEY));
  return sanitizeReadingSize(width, height);
}

export function saveReadingSize(size: ReadingSize): void {
  const store = storage();
  if (!store) return;
  const safe = sanitizeReadingSize(size.width, size.height);
  if (!safe) return;
  store.setItem(SIZE_WIDTH_KEY, String(safe.width));
  store.setItem(SIZE_HEIGHT_KEY, String(safe.height));
}

export function clearReadingSize(): void {
  const store = storage();
  if (!store) return;
  store.removeItem(SIZE_WIDTH_KEY);
  store.removeItem(SIZE_HEIGHT_KEY);
}

export function sanitizeReadingScrim(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_READING_SCRIM;
  return Math.min(0.8, Math.max(0, value));
}

export function loadReadingScrim(): number {
  const store = storage();
  if (!store) return DEFAULT_READING_SCRIM;
  return sanitizeReadingScrim(Number(store.getItem(SCRIM_KEY)));
}

export function saveReadingScrim(value: number): void {
  const store = storage();
  if (!store) return;
  store.setItem(SCRIM_KEY, String(sanitizeReadingScrim(value)));
}
