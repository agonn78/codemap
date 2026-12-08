import { expect, test } from "./support/fixtures";
import {
  DEMO_FILES,
  loadDemo,
  openFileBySearch,
  openLegend,
  readingDialogs,
  readingDock,
} from "./support/ui";

test.describe("démarrage et démonstration", () => {
  test("charge l'interface et la carte de démonstration", async ({ page }) => {
    await loadDemo(page);

    await expect(page.getByText("CodeMap", { exact: true })).toBeVisible();
    await expect(page.getByRole("banner").getByText("atlas-platform")).toBeVisible();
    await page.getByRole("button", { name: "Projet", exact: true }).click();
    await expect(
      page.getByRole("menuitem", { name: /Charger la démonstration/ }),
    ).toContainText(DEMO_FILES.toLocaleString("fr-FR"));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    const canvas = page.locator("canvas.codemap-canvas");
    await expect(canvas).toHaveAttribute("role", "application");
    await expect(canvas).toHaveAttribute("aria-label", "Carte interactive du projet");

    // The minimap and the HUD are rendered once the engine has a layout.
    await expect(page.getByRole("application", { name: /Mini-carte/ })).toBeVisible();
    await expect(page.getByText("Vue d'ensemble", { exact: true }).first()).toBeVisible();
    await expect(page.locator("main").getByText(/fichiers/).first()).toBeVisible();
  });
});

test.describe("recherche et lecture", () => {
  test("recherche un fichier et ouvre sa fenêtre de lecture", async ({ page }) => {
    await loadDemo(page);
    await openFileBySearch(page, "CanvasView");

    const dialog = readingDialogs(page).first();
    await expect(dialog).toHaveAttribute("aria-label", /^Lecture de CanvasView/);
    await expect(dialog.locator(".cm-content")).toContainText("synthetic demo module");
    await expect(dialog.getByText(/lignes · démonstration/)).toBeVisible();

    // CodeMirror is read-only and keyboard reachable.
    await expect(dialog.locator(".cm-content")).toHaveAttribute("aria-readonly", "true");
  });

  test("gère deux fenêtres, la réduction, la restauration et le côte à côte", async ({
    page,
  }) => {
    await loadDemo(page);
    await openFileBySearch(page, "CanvasView");
    await openFileBySearch(page, "CommandPalette");

    const visibleDialogs = page.locator('[role="dialog"][aria-label^="Lecture de "]:visible');
    await expect(visibleDialogs).toHaveCount(2);
    const dock = readingDock(page);
    await expect(dock).toBeVisible();
    await expect(dock).toContainText("Lecture · 2");

    // Minimise the first window from its own header button.
    await visibleDialogs.first().getByRole("button", { name: "Réduire la lecture" }).click();
    await expect(dock).toContainText("1 réduite");
    await expect(visibleDialogs).toHaveCount(1);
    // Minimised windows release their CodeMirror view; only live windows keep one.
    const readingEditors = page.locator(
      '[role="dialog"][aria-label^="Lecture de "] .cm-editor',
    );
    await expect(readingEditors).toHaveCount(1);

    // Restore the minimised window from its dock tab.
    await dock.getByRole("button", { name: /^Ouvrir CanvasView/ }).click();
    await expect(visibleDialogs).toHaveCount(2);
    await expect(readingEditors).toHaveCount(2);
    await expect(dock).not.toContainText("réduite");

    // Tile both windows side by side. WebKit applies the new transforms on
    // the next layout pass, so poll the geometry instead of reading it once.
    await dock.getByRole("button", { name: "Côte à côte" }).click();
    type Box = { x: number; y: number; width: number; height: number };
    const readBoxes = async (): Promise<Box[]> =>
      page.locator('[role="dialog"][aria-label^="Lecture de "]:visible').evaluateAll(
        (elements: Element[]) =>
          elements.map((element) => {
            const rect = element.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          }),
      );
    await expect
      .poll(async () => {
        const boxes = await readBoxes();
        return boxes.length === 2 ? Math.abs((boxes[0]?.x ?? 0) - (boxes[1]?.x ?? 0)) : 0;
      })
      .toBeGreaterThan(100);
    const [first, second] = await readBoxes();
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) return;
    expect(Math.abs(first.y - second.y)).toBeLessThan(4);
    expect(first.width).toBeGreaterThan(280);
    expect(second.width).toBeGreaterThan(280);
  });
});

test.describe("comparaison et configuration", () => {
  test("compare deux fichiers avec un diff ligne à ligne", async ({ page }) => {
    await loadDemo(page);
    await openFileBySearch(page, "CanvasView");
    await openFileBySearch(page, "CommandPalette");

    const dock = readingDock(page);
    await dock.getByRole("button", { name: "Comparer" }).click();
    const dialog = page.getByRole("dialog", { name: "Diff ligne à ligne" });
    await expect(dialog).toBeVisible();
    const diff = dialog.getByTestId("compare-diff");
    await expect(diff.locator(".cm-mergeView")).toBeVisible();
    await expect(dialog.getByText(/changements?$/).first()).toBeVisible();

    // Swapping the two sides keeps a valid, highlighted diff.
    await dialog.getByRole("button", { name: "Inverser les deux fichiers" }).click();
    await expect(diff.locator(".cm-mergeView")).toBeVisible();
    await dialog.getByRole("button", { name: "Changement suivant" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // The compare button is also available from each reading window.
    await readingDialogs(page)
      .first()
      .getByRole("button", { name: "Comparer avec un autre fichier" })
      .click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("applique le mode épuré depuis la configuration", async ({ page }) => {
    await loadDemo(page);
    await page.getByRole("button", { name: "Ouvrir la configuration" }).click();
    const settings = page.getByRole("dialog", { name: "Configuration" });
    await expect(settings).toBeVisible();
    await settings.getByRole("button", { name: "Mode épuré" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Légende", exact: true })).toBeHidden();
    await expect(page.getByRole("application", { name: /Mini-carte/ })).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Ouvrir les réglages d'interaction" }),
    ).toBeHidden();
    // The calm preset keeps search, navigation and recent files.
    await expect(page.locator("#global-search-input")).toBeVisible();
    await expect(page.getByText("Diagnostics", { exact: true })).toBeHidden();

    // Re-enable everything from the always-visible top bar button.
    await page.getByRole("button", { name: "Ouvrir la configuration" }).click();
    await settings.getByRole("button", { name: "Tout activer" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Légende", exact: true })).toBeVisible();
    await expect(page.getByRole("application", { name: /Mini-carte/ })).toBeVisible();
    await expect(page.locator("#global-search-input")).toBeVisible();
  });
});

test.describe("rendu instancié expérimental", () => {
  test("affiche, recolore et change de thème avec le renderer instancié", async ({ page }) => {
    await loadDemo(page, DEMO_FILES, "&renderer=instanced");
    const canvas = page.locator("canvas.codemap-canvas");
    await expect(canvas).toHaveAttribute("data-renderer", "instanced");
    await expect(page.getByText("Erreur locale")).toHaveCount(0);

    const legend = await openLegend(page);
    await legend
      .getByRole("group", { name: "Mode de couleur de la carte" })
      .getByRole("button", { name: "Colorer la carte par taille" })
      .click();
    await expect(legend.getByText("petit → grand")).toBeVisible();

    await page.getByRole("button", { name: "Ouvrir la configuration" }).click();
    const settings = page.getByRole("dialog", { name: "Configuration" });
    await settings.getByRole("button", { name: "Clair" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await settings.getByRole("button", { name: "Système" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Erreur locale")).toHaveCount(0);
  });
});

test.describe("rendu graphique historique", () => {
  test("force le rendu Graphics avec ?renderer=graphics", async ({ page }) => {
    await loadDemo(page, DEMO_FILES, "&renderer=graphics");
    const canvas = page.locator("canvas.codemap-canvas");
    await expect(canvas).toHaveAttribute("data-renderer", "graphics");
    await expect(page.getByText("Erreur locale")).toHaveCount(0);
  });
});

test.describe("légende et modes de couleur", () => {
  test("ouvre la légende et change le mode de couleur", async ({ page }) => {
    await loadDemo(page);
    const legend = await openLegend(page);

    await expect(legend).toContainText("Langage");
    const modeGroup = legend.getByRole("group", { name: "Mode de couleur de la carte" });
    const sizeButton = modeGroup.getByRole("button", { name: "Colorer la carte par taille" });
    await expect(sizeButton).toHaveAttribute("aria-pressed", "false");
    await sizeButton.click();
    await expect(sizeButton).toHaveAttribute("aria-pressed", "true");
    await expect(legend.getByText("petit → grand")).toBeVisible();

    // The Git mode is always offered; without a repository it explains why.
    await modeGroup.getByRole("button", { name: "Colorer la carte par git" }).click();
    await expect(legend.getByText(/Aucun statut Git fourni/)).toBeVisible();

    // L toggles the legend from the keyboard.
    await page.keyboard.press("l");
    await expect(legend).toBeHidden();
  });
});

test.describe("panneau Git", () => {
  test.use({ baseURL: "http://127.0.0.1:8092" });

  test("affiche le dépôt fixture et le diff du fichier modifié", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
    await expect(page.getByText("réel", { exact: true })).toBeVisible();

    const panel = page.getByRole("complementary", { name: "Panneau de détails" });
    await expect(panel).toBeVisible();
    // Wait for the asynchronous status call before choosing the strict or the
    // documented soft branch.
    await expect(panel.getByText("Lecture du dépôt…")).toHaveCount(0);

    const noRepository = panel.getByText("Aucun dépôt Git détecté pour ce projet.");
    if (await noRepository.isVisible().catch(() => false)) {
      // Soft fallback for hosts without a usable Git binary: the UI must
      // explain the absence instead of breaking.
      test.info().annotations.push({
        type: "note",
        description: "Dépôt Git indisponible dans cet environnement ; assertion souple.",
      });
      await expect(noRepository).toBeVisible();
      return;
    }

    await expect(panel.getByText("Git", { exact: true })).toBeVisible();
    await expect(panel.getByText("main", { exact: true })).toBeVisible();
    await expect(panel.getByText("modifié", { exact: true })).toBeVisible();
    await expect(panel.getByText(/1 changement/)).toBeVisible();

    await panel.getByRole("button", { name: /src\/main\.go/ }).click();
    await expect(panel.locator("pre")).toContainText("E2E: working tree change");
    await expect(panel.getByText("Travail", { exact: true })).toBeVisible();
  });
});
test.describe("typographie du code", () => {
  test("change la police, la taille et l'interligne des fichiers", async ({ page }) => {
    await loadDemo(page);
    await page.getByRole("button", { name: "Ouvrir la configuration" }).click();
    const settings = page.getByRole("dialog", { name: "Configuration" });
    await expect(settings).toBeVisible();

    await settings.getByRole("combobox", { name: "Police" }).selectOption("jetbrains");
    const size = settings.locator("#settings-code-font-size");
    await size.evaluate((element) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "16");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const preview = settings.getByLabel("Aperçu de la police du code");
    await expect(preview).toHaveCSS("font-size", "16px");
    await expect(preview).toHaveCSS("font-family", /JetBrains Mono/);
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();

    await openFileBySearch(page, "CanvasView");
    const scroller = readingDialogs(page).first().locator(".cm-scroller");
    await expect(scroller).toHaveCSS("font-size", "16px");
    await expect(scroller).toHaveCSS("font-family", /JetBrains Mono/);
  });
});
