import { expect, test } from "./support/fixtures";
import { toggleMode } from "./support/ui";

test.describe("relations", () => {
  test.use({ baseURL: "http://127.0.0.1:8092" });

  test("active le mode Relations et affiche les dépendances C", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
    await expect(page.getByText("réel", { exact: true })).toBeVisible();

    // The relation cache is fed by the asynchronous index. Wait for it before
    // toggling the mode so the assertions do not race the first batch.
    await expect
      .poll(
        async () => {
          const response = await request.get("/api/v1/index/status");
          const status = (await response.json()) as { state?: string };
          return status.state;
        },
        { timeout: 45_000 },
      )
      .toBe("ready");

    await toggleMode(page, /Relations/);

    const panel = page.getByRole("complementary", { name: "Relations entre fichiers" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Expérimental", { exact: true })).toBeVisible();
    await expect(panel.getByText("Relations principales")).toBeVisible();
    await expect(panel.getByText(/example\.h/).first()).toBeVisible();
    await expect(page.getByTestId("relations-canvas")).toBeVisible();

    // Select main.c through the real search UI; the panel must switch from
    // the overview to the focused file neighborhood.
    const input = page.locator("#global-search-input");
    await input.click();
    await input.fill("main.c");
    const results = page.getByRole("listbox", { name: "Résultats de recherche" });
    await expect(results).toBeVisible();
    await results
      .getByRole("option")
      .filter({ hasText: "main.c" })
      .first()
      .click();

    const outgoing = panel.getByRole("region", { name: "Dépend de" });
    await expect(outgoing).toBeVisible();
    await expect(outgoing).toContainText("example.h");
    await expect(outgoing).toContainText("Inclusion");
    await expect(panel.getByText("Fichier sélectionné")).toBeVisible();

    await toggleMode(page, /Relations/);
    await expect(panel).toBeHidden();
    await expect(page.getByTestId("relations-canvas")).toHaveCount(0);
  });
});
