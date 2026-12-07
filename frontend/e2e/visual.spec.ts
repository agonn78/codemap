import { expect, test } from "./support/fixtures";
import { loadDemo, openFileBySearch, readingDialogs } from "./support/ui";

/**
 * Visual baselines are platform-specific and are regenerated with
 *   npx playwright test --project=chromium --update-snapshots
 *   npx playwright test --project=webkit --update-snapshots
 *
 * They are tagged @visual so the optional CI job (and other I/O constrained
 * runners) can skip pixel comparisons while still running the functional and
 * accessibility suites: npx playwright test --grep-invert @visual
 */
test.describe("régression visuelle", () => {
  test("carte de démonstration @visual", async ({ page }) => {
    await loadDemo(page);
    const canvas = page.locator("canvas.codemap-canvas");
    await expect(canvas).toBeVisible();
    // Let the PixiJS ticker go idle (it stops after 1.2 s without changes).
    await page.waitForTimeout(1_600);
    await expect(canvas).toHaveScreenshot("demo-map.png", {
      maxDiffPixelRatio: 0.03,
    });
  });

  test("fenêtre de lecture @visual", async ({ page }) => {
    await loadDemo(page);
    await openFileBySearch(page, "CanvasView");
    const dialog = readingDialogs(page).first();
    await expect(dialog.locator(".cm-content")).toContainText("synthetic demo module");
    await page.waitForTimeout(300);
    await expect(dialog).toHaveScreenshot("demo-reading.png", {
      maxDiffPixelRatio: 0.03,
    });
  });
});
