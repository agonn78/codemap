import type { ResolvedTheme, ThemePreference } from "../types";

/**
 * Default preference: follow the operating system. A dark desktop keeps the
 * historical dark rendering, a light desktop gets the light palette.
 */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = "system";

export const THEME_PREFERENCES: readonly ThemePreference[] = ["dark", "light", "system"];

export const SYSTEM_THEME_QUERY = "(prefers-color-scheme: dark)";

export interface UiThemeColors {
  readonly background: string;
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentContrast: string;
}

/**
 * Core colours mirrored from `app.css`. Keep them in sync: they drive the
 * browser chrome (meta theme-color) and the contrast regression test.
 */
export const THEME_COLORS: Readonly<Record<ResolvedTheme, UiThemeColors>> = {
  dark: {
    background: "#0b0e13",
    surface: "#0d1219",
    text: "#d8e1ed",
    muted: "#7e8ca0",
    accent: "#8ab4ff",
    accentContrast: "#0b1119",
  },
  light: {
    background: "#f3f5f9",
    surface: "#ffffff",
    text: "#1c2635",
    muted: "#5f6f85",
    accent: "#2b68c6",
    accentContrast: "#ffffff",
  },
};

/** Accepts only a known preference; anything else (missing, legacy, junk) falls back to `system`. */
export function sanitizeThemePreference(value: unknown): ThemePreference {
  return value === "dark" || value === "light" || value === "system"
    ? value
    : DEFAULT_THEME_PREFERENCE;
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  return prefersDark ? "dark" : "light";
}

/** Resolves a matchMedia result without touching the DOM (testable). */
export function themeFromMedia(
  media: Pick<MediaQueryList, "matches"> | null | undefined,
): ResolvedTheme {
  return media?.matches === true ? "dark" : "light";
}

/** Current OS preference; defaults to dark when matchMedia is unavailable. */
export function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "dark";
  return themeFromMedia(window.matchMedia(SYSTEM_THEME_QUERY));
}

export function themeColor(theme: ResolvedTheme): string {
  return THEME_COLORS[theme].background;
}

/** Applies the resolved theme to <html>, `color-scheme` and the theme-color metas. */
export function applyTheme(theme: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const color = themeColor(theme);
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", color);
  }
}

/** Subscribes to OS theme changes while the `system` preference is active. */
export function watchSystemTheme(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const media = window.matchMedia(SYSTEM_THEME_QUERY);
  const handler = (): void => listener();
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", handler);
    return () => media.removeEventListener("change", handler);
  }
  // Older WebKit only exposes the deprecated listener API.
  media.addListener(handler);
  return () => media.removeListener(handler);
}
