import { expect, test } from "./support/fixtures";
import { expectNoSeriousViolations } from "./support/a11y";
import {
  loadDemo,
  openFileBySearch,
  openLegend,
  readingDialogs,
  readingDock,
} from "./support/ui";

const MOD_KEY = process.platform === "darwin" ? "Meta" : "Control";

test.describe("audit accessibilité axe", () => {
  test("accueil de la carte", async ({ page }) => {
    await loadDemo(page);
    await expectNoSeriousViolations(page, "accueil");
  });

  test("dialogue projet", async ({ page }) => {
    await loadDemo(page);
    await page.getByRole("button", { name: "Projet", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Projet local" });
    await expect(dialog).toBeVisible();
    await expectNoSeriousViolations(page, "dialogue-projet", {
      include: '[role="dialog"][aria-labelledby="project-dialog-title"]',
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("réglages d'interaction", async ({ page }) => {
    await loadDemo(page);
    await page.getByRole("button", { name: "Ouvrir les réglages d'interaction" }).click();
    const dialog = page.getByRole("dialog", { name: "Configuration" });
    await expect(dialog).toBeVisible();
    await expectNoSeriousViolations(page, "reglages", {
      include: '[role="dialog"][aria-labelledby="settings-title"]',
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("palette de commandes", async ({ page }) => {
    await loadDemo(page);
    await page.keyboard.press(`${MOD_KEY}+k`);
    const dialog = page.getByRole("dialog", { name: "Palette de commandes" });
    await expect(dialog).toBeVisible();
    await expectNoSeriousViolations(page, "palette", {
      include: '[role="dialog"][aria-labelledby="palette-title"]',
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("légende des couleurs", async ({ page }) => {
    await loadDemo(page);
    const legend = await openLegend(page);
    await expect(legend).toBeVisible();
    await expectNoSeriousViolations(page, "legende", {
      include: 'section[aria-label="Légende des couleurs de la carte"]',
    });
  });

  test("comparaison de fichiers", async ({ page }) => {
    await loadDemo(page);
    await openFileBySearch(page, "CanvasView");
    await openFileBySearch(page, "CommandPalette");
    await readingDock(page).getByRole("button", { name: "Comparer" }).click();
    const dialog = page.getByRole("dialog", { name: "Diff ligne à ligne" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("compare-diff").locator(".cm-mergeView")).toBeVisible();
    await expectNoSeriousViolations(page, "comparaison", {
      include: '[role="dialog"][aria-labelledby="compare-title"]',
    });
  });

  test("fenêtre de lecture", async ({ page }) => {
    await loadDemo(page);
    await openFileBySearch(page, "CanvasView");
    const dialog = readingDialogs(page).first();
    await expect(dialog).toBeVisible();
    await expectNoSeriousViolations(page, "lecture", {
      include: '[role="dialog"][aria-label^="Lecture de "]',
    });
  });
});