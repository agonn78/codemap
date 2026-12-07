import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_COLORS,
  THEME_PREFERENCES,
  resolveTheme,
  sanitizeThemePreference,
  themeColor,
  themeFromMedia,
} from "./theme";

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const normalized = hex.replace("#", "");
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

describe("theme preference", () => {
  it("defaults to system so a dark OS keeps the historical rendering", () => {
    expect(DEFAULT_THEME_PREFERENCE).toBe("system");
    expect(THEME_PREFERENCES).toEqual(["dark", "light", "system"]);
  });

  it("sanitizes persisted and legacy values", () => {
    expect(sanitizeThemePreference("dark")).toBe("dark");
    expect(sanitizeThemePreference("light")).toBe("light");
    expect(sanitizeThemePreference("system")).toBe("system");
    for (const invalid of [undefined, null, "", "Dark", "auto", 42, {}, []]) {
      expect(sanitizeThemePreference(invalid)).toBe("system");
    }
  });

  it("resolves explicit preferences without consulting the OS", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("light", false)).toBe("light");
  });

  it("follows prefers-color-scheme for system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(themeFromMedia({ matches: true })).toBe("dark");
    expect(themeFromMedia({ matches: false })).toBe("light");
    expect(themeFromMedia(null)).toBe("light");
    expect(themeFromMedia(undefined)).toBe("light");
  });

  it("exposes the browser theme colour", () => {
    expect(themeColor("dark")).toBe(THEME_COLORS.dark.background);
    expect(themeColor("light")).toBe(THEME_COLORS.light.background);
  });
});

describe("theme contrast", () => {
  for (const theme of ["dark", "light"] as const) {
    it("keeps the main text/background pairs above WCAG AA in " + theme, () => {
      const colors = THEME_COLORS[theme];
      const pairs: ReadonlyArray<readonly [string, string, string]> = [
        ["text on background", colors.text, colors.background],
        ["text on surface", colors.text, colors.surface],
        ["muted on surface", colors.muted, colors.surface],
        ["muted on background", colors.muted, colors.background],
        ["accent on surface", colors.accent, colors.surface],
        ["accent on background", colors.accent, colors.background],
        ["accent-contrast on accent", colors.accentContrast, colors.accent],
      ];
      for (const [label, foreground, background] of pairs) {
        expect(contrast(foreground, background), label).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
