import { expect, test as base } from "@playwright/test";

/**
 * Every spec starts from the same UI preferences. They live in the backend
 * SQLite store (not in the browser context), so without this reset one test
 * could inherit `ui.legendOpen`, `ui.colorMode` or `ui.panelOpen` from the
 * previous one. The default values mirror App.tsx / *Preferences modules.
 */
const DEFAULT_PREFERENCES: Readonly<Record<string, unknown>> = {
  "ui.zoomSpeed": 1,
  "ui.panSpeed": 1,
  "ui.scrollMode": process.platform === "darwin" ? "pan" : "zoom",
  "ui.hudVisible": true,
  "ui.minimapVisible": true,
  "ui.readingScrim": 0.46,
  "ui.colorMode": "language",
  "ui.legendOpen": false,
  "ui.theme": "dark",
  "ui.codeFont": "system",
  "ui.codeFontCustom": "",
  "ui.codeFontSize": 13,
  "ui.codeLineHeight": 1.65,
  "ui.codeLigatures": true,
  "ui.panelOpen": true,
  "ui.features": {
    git: true,
    codeIntel: true,
    relations: true,
    aiExplain: true,
    multiWindow: true,
    favorites: true,
    recent: true,
    notes: true,
    navigation: true,
    search: true,
    legend: true,
    minimap: true,
    zoomHud: true,
    diagnostics: true,
    metadata: true,
    mapBadge: true,
  },
};

export const test = base.extend({
  page: async ({ page, request }, use) => {
    const response = await request.put("/api/preferences", {
      data: DEFAULT_PREFERENCES,
    });
    expect(response.ok(), "reset des préférences e2e").toBe(true);
    await use(page);
  },
});

export { expect };
