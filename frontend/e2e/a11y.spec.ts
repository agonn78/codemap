import { expect, test } from "./support/fixtures";
import { expectNoSeriousViolations } from "./support/a11y";
import {
  loadDemo,
  openFileBySearch,
  openLegend,
  readingDialogs,
  readingDock,
  toggleMode,
} from "./support/ui";

const MOD_KEY = process.platform === "darwin" ? "Meta" : "Control";

test.describe("audit accessibilité axe", () => {
  test.describe("observatory", () => {
    test.use({ baseURL: "http://127.0.0.1:8092" });

    test("panneau AI Live Observatory", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
      await toggleMode(page, /AI Live Observatory/);
      const panel = page.getByRole("complementary", { name: "AI Live Observatory" });
      await expect(panel).toBeVisible();
      await expectNoSeriousViolations(page, "observatory-intro", {
        include: 'aside[aria-label="AI Live Observatory"]',
      });

      await panel.getByLabel("Nom de l'agent").fill("OpenCode");
      await panel.getByRole("button", { name: "Démarrer Live" }).click();
      await expect(panel.getByText("OpenCode", { exact: true })).toBeVisible();
      await expectNoSeriousViolations(page, "observatory-live", {
        include: 'aside[aria-label="AI Live Observatory"]',
      });
    });
  });

  test.describe("ai explain", () => {
    test.use({ baseURL: "http://127.0.0.1:8092" });

    test("panneau AI Explain", async ({ page, request }) => {
      await page.goto("/");
      await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
      await expect
        .poll(async () => {
          const response = await request.get("/api/v1/index/status");
          const status = (await response.json()) as { state?: string };
          return status.state;
        })
        .toBe("ready");
      const input = page.locator("#global-search-input");
      await input.click();
      await input.fill("main.go");
      await page
        .getByRole("listbox", { name: "Résultats de recherche" })
        .getByRole("option")
        .filter({ hasText: "main.go" })
        .first()
        .click();
      await page
        .getByRole("complementary", { name: "Panneau de détails" })
        .getByRole("button", { name: /Expliquer avec l'IA/ })
        .click();
      const panel = page.getByRole("complementary", { name: "AI Explain" });
      await expect(panel).toBeVisible();
      await expect(panel.getByText("Résumé", { exact: true })).toBeVisible();
      await expectNoSeriousViolations(page, "ai-explain", {
        include: 'aside[aria-label="AI Explain"]',
      });
    });
  });

  test.describe("relations", () => {
    test.use({ baseURL: "http://127.0.0.1:8092" });

    test("panneau Relations", async ({ page, request }) => {
      await page.goto("/");
      await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
      await expect
        .poll(async () => {
          const response = await request.get("/api/v1/index/status");
          const status = (await response.json()) as { state?: string };
          return status.state;
        })
        .toBe("ready");
      await toggleMode(page, /Relations/);
      const panel = page.getByRole("complementary", { name: "Relations entre fichiers" });
      await expect(panel).toBeVisible();
      await expectNoSeriousViolations(page, "relations", {
        include: 'aside[aria-label="Relations entre fichiers"]',
      });
    });
  });

  test("accueil de la carte", async ({ page }) => {
    await loadDemo(page);
    await expectNoSeriousViolations(page, "accueil");
  });

  test("accueil thème clair", async ({ page }) => {
    await loadDemo(page);
    await page.getByRole("button", { name: "Ouvrir la configuration" }).click();
    const settings = page.getByRole("dialog", { name: "Configuration" });
    await settings.getByRole("button", { name: "Clair" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expectNoSeriousViolations(page, "accueil-clair");
  });

  test("dialogue projet", async ({ page }) => {
    await loadDemo(page);

    await page.getByRole("button", { name: "Modes", exact: true }).click();
    const modes = page.getByRole("menu", { name: "Modes expérimentaux" });
    await expect(modes).toBeVisible();
    await expectNoSeriousViolations(page, "menu-modes", {
      include: '[role="menu"][aria-label="Modes expérimentaux"]',
    });
    await page.keyboard.press("Escape");
    await expect(modes).toBeHidden();

    await page.getByRole("button", { name: "Projet", exact: true }).click();
    const projectMenu = page.getByRole("menu", { name: "Projet et démonstration" });
    await expect(projectMenu).toBeVisible();
    await expectNoSeriousViolations(page, "menu-projet", {
      include: '[role="menu"][aria-label="Projet et démonstration"]',
    });
    await page.getByRole("menuitem", { name: /Ouvrir un dossier réel/ }).click();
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
