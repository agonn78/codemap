import { expect, type Page } from "@playwright/test";

export const DEMO_FILES = 1_200;

/** Loads the deterministic demo map and waits until the first layout is done. */
export async function loadDemo(page: Page, files = DEMO_FILES): Promise<void> {
  await page.goto(`/?demo=${files}`);
  await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
  // The demo button reads "Construction…" while the layout worker is busy.
  await expect(page.getByRole("button", { name: /Démo/ })).toBeEnabled();
  // The badge is replaced once the first camera snapshot is published.
  await expect(page.getByText("Initialisation", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Construction de la carte")).toHaveCount(0);
}

export function readingDialogs(page: Page) {
  return page.locator('[role="dialog"][aria-label^="Lecture de "]');
}

export function readingDock(page: Page) {
  return page.getByRole("toolbar", { name: "Fenêtres de lecture" });
}

/**
 * Opens a file through the real search UI and waits for its reading window.
 * Search is used instead of clicking PixiJS coordinates so the test stays
 * independent of the treemap geometry.
 */
export async function openFileBySearch(page: Page, query: string): Promise<void> {
  const input = page.locator("#global-search-input");
  await input.click();
  await input.fill(query);
  const results = page.getByRole("listbox", { name: "Résultats de recherche" });
  await expect(results).toBeVisible();
  const option = results.getByRole("option").filter({ hasText: query }).first();
  await expect(option).toBeVisible();
  await option.click();
  const dialog = readingDialogs(page).filter({ hasText: new RegExp(query, "i") }).first();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".cm-editor")).toBeVisible();
}

export async function openLegend(page: Page) {
  const toggle = page.getByRole("button", { name: "Légende", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  return page.getByRole("region", { name: "Légende des couleurs de la carte" });
}
