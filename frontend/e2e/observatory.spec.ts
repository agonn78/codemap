import { appendFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./support/fixtures";
import { toggleMode } from "./support/ui";

test.use({ baseURL: "http://127.0.0.1:8092" });

test.describe("AI Live Observatory", () => {
  test("observe deux modifications, la timeline et le diff", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await expect(page.locator("canvas.codemap-canvas")).toBeVisible();
    await expect(page.getByText("réel", { exact: true })).toBeVisible();

    const projects = await page.request.get("/api/v1/projects");
    const listing = (await projects.json()) as { active?: { root?: string } };
    const root = listing.active?.root;
    expect(root).toBeTruthy();
    if (!root) return;

    await toggleMode(page, /AI Live Observatory/);
    const panel = page.getByRole("complementary", { name: "AI Live Observatory" });
    await expect(panel).toBeVisible();
    await panel.getByLabel("Nom de l'agent").fill("OpenCode");
    await panel.getByRole("button", { name: "Démarrer Live" }).click();
    await expect(panel.getByText("OpenCode", { exact: true })).toBeVisible();

    // Manual multi-agent declaration: add a second identity and select it.
    await panel.getByLabel("Nom du nouvel agent").fill("Claude");
    await panel.getByRole("button", { name: "+", exact: true }).click();
    const claude = panel.getByRole("button", { name: "Claude", exact: true });
    await expect(claude).toBeVisible();
    await claude.click();
    await expect(claude).toHaveAttribute("aria-pressed", "true");
    await panel.getByRole("button", { name: "OpenCode", exact: true }).click();
    await expect(
      panel.getByRole("button", { name: "OpenCode", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    appendFileSync(join(root, "src", "main.go"), "// live observatory e2e one\n");
    const events = panel.locator('[data-observatory-event="true"]');
    await expect(events).toHaveCount(1, { timeout: 20_000 });
    await expect(events.first()).toContainText("main.go");

    await events.first().click();
    await panel.getByRole("button", { name: "Voir le diff" }).click();
    const firstDiff = page.getByRole("dialog", { name: "main.go" });
    await expect(firstDiff).toBeVisible();
    await expect(firstDiff.getByLabel("Diff unifié")).toBeVisible();
    await expect(firstDiff.getByLabel("Diff unifié")).toContainText("live observatory e2e one");
    await page.keyboard.press("Escape");
    await expect(firstDiff).toBeHidden();

    appendFileSync(join(root, "src", "main.go"), "// live observatory e2e two\n");
    await expect(events).toHaveCount(2, { timeout: 20_000 });
    await events.nth(1).click();
    await panel.getByRole("button", { name: "Voir le diff" }).click();
    const secondDiff = page.getByRole("dialog", { name: "main.go" });
    await expect(secondDiff).toBeVisible();
    await expect(secondDiff.locator(".cm-mergeView")).toBeVisible();
    await expect(secondDiff.locator(".cm-mergeView")).toContainText("live observatory e2e two");
    await page.keyboard.press("Escape");
    await expect(secondDiff).toBeHidden();

    // New files arrive through a structural refresh and are captured too.
    // A unique name isolates the chromium and webkit projects that share the
    // same fixture repository.
    const createdName = "live-new-" + Date.now() + ".ts";
    writeFileSync(
      join(root, "src", createdName),
      "export const live = 1;\nexport const added = 2;\n",
    );
    await expect(events).toHaveCount(3, { timeout: 25_000 });
    await events.nth(2).click();
    await panel.getByRole("button", { name: "Voir le diff" }).click();
    const createdDiff = page.getByRole("dialog", { name: createdName });
    await expect(createdDiff).toBeVisible();
    await expect(createdDiff.locator(".cm-mergeView")).toBeVisible();
    await expect(createdDiff.locator(".cm-mergeView")).toContainText("export const live = 1;");
    await page.keyboard.press("Escape");
    await expect(createdDiff).toBeHidden();

    // Deleting the file produces a final event with the cached content.
    unlinkSync(join(root, "src", createdName));
    await expect(events).toHaveCount(4, { timeout: 25_000 });
    await events.nth(3).click();
    await panel.getByRole("button", { name: "Voir le diff" }).click();
    const deletedDiff = page.getByRole("dialog", { name: createdName });
    await expect(deletedDiff).toBeVisible();
    await expect(deletedDiff.locator(".cm-mergeView")).toBeVisible();
    await expect(deletedDiff.locator(".cm-mergeView")).toContainText("export const live = 1;");
    await page.keyboard.press("Escape");
    await expect(deletedDiff).toBeHidden();

    // Selecting an event already freezes the view.
    await expect(panel.getByText(/vue figée/)).toBeVisible();
    await panel.getByRole("button", { name: "Direct" }).click();
    await expect(panel.getByText(/vue figée/)).toBeHidden();
    await panel.getByRole("button", { name: "Pause" }).click();
    await expect(panel.getByText(/vue figée/)).toBeVisible();
    await panel.getByRole("button", { name: "Direct" }).click();
    await expect(panel.getByText(/vue figée/)).toBeHidden();
  });
});
