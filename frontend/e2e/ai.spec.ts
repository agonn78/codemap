import { expect, test } from "./support/fixtures";

test.describe("AI Explain", () => {
  test.use({ baseURL: "http://127.0.0.1:8092" });

  test("explique un fichier, affiche les faits et met en cache", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
    await expect(page.getByText("réel", { exact: true })).toBeVisible();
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
    const results = page.getByRole("listbox", { name: "Résultats de recherche" });
    await expect(results).toBeVisible();
    await results
      .getByRole("option")
      .filter({ hasText: "main.go" })
      .first()
      .click();

    const sidePanel = page.getByRole("complementary", { name: "Panneau de détails" });
    await sidePanel.getByRole("button", { name: /Expliquer avec l'IA/ }).click();
    const panel = page.getByRole("complementary", { name: "AI Explain" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Expérimental", { exact: true })).toBeVisible();
    await expect(panel.getByText("Résumé", { exact: true })).toBeVisible();
    await expect(panel.getByText(/point d'entrée du programme/)).toBeVisible();
    await expect(panel.getByText(/Faits détectés par CodeMap/)).toBeVisible();
    await expect(panel.getByText(/Nouvelle analyse|Résultat en cache/)).toBeVisible();
    await expect(panel.getByText(/100 % local/)).toBeVisible();

    // Reopening the same file uses the backend cache.
    await panel.getByRole("button", { name: "Fermer AI Explain" }).click();
    await expect(panel).toBeHidden();
    await sidePanel.getByRole("button", { name: /Expliquer avec l'IA/ }).click();
    await expect(page.getByText(/Résultat en cache/)).toBeVisible();

    // Relancer force une nouvelle génération.
    await page.getByRole("button", { name: "Relancer" }).click();
    await expect(page.getByText(/Nouvelle analyse/)).toBeVisible();
    await expect(page.getByText(/point d'entrée du programme/)).toBeVisible();
  });
});
