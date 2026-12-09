import { expect, test } from "./support/fixtures";
import {
  loadDemo,
  openFileBySearch,
  readingDialogs,
  readingDock,
} from "./support/ui";

type FrameStats = {
  readonly frames: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly over16: number;
  readonly over20: number;
  readonly over33: number;
};

function stats(frames: readonly number[]): FrameStats {
  const sorted = [...frames].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] ?? 0;
  return {
    frames: frames.length,
    p95,
    p99,
    max: sorted[sorted.length - 1] ?? 0,
    over16: frames.filter((value) => value > 16.7).length,
    over20: frames.filter((value) => value > 20).length,
    over33: frames.filter((value) => value > 33).length,
  };
}

async function collectGarbage(page: import("@playwright/test").Page): Promise<void> {
  try {
    const session = await page.context().newCDPSession(page);
    await session.send("HeapProfiler.collectGarbage");
    await session.detach();
  } catch {
    // WebKit and non-Chromium engines do not expose this CDP command.
  }
}

async function measureThemeSwitch(page: import("@playwright/test").Page): Promise<number> {
  await page.getByRole("button", { name: "Ouvrir la configuration" }).click();
  const settings = page.getByRole("dialog", { name: "Configuration" });
  await expect(settings).toBeVisible();
  const themeMs = await page.evaluate(async () => {
    const button = Array.from(document.querySelectorAll("button")).find(
      (candidate) => candidate.textContent === "Clair",
    );
    if (!button) return -1;
    const started = performance.now();
    button.click();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    return performance.now() - started;
  });
  await settings.getByRole("button", { name: "Système" }).click();
  await page.keyboard.press("Escape");
  return themeMs;
}

async function heapMb(page: import("@playwright/test").Page): Promise<number | null> {
  const bytes = await page.evaluate(() => {
    const memory = (performance as Performance & {
      memory?: { usedJSHeapSize: number };
    }).memory;
    return memory?.usedJSHeapSize ?? null;
  });
  return bytes === null ? null : Math.round(bytes / 1024 / 1024);
}

/**
 * Drives a continuous pan from inside the page. Dispatching one keydown per
 * animation frame avoids Playwright round-trips polluting the frame samples.
 */
async function panFrames(
  page: import("@playwright/test").Page,
  count = 120,
): Promise<FrameStats> {
  const frames = await page.evaluate(async (frameCount) => {
    const result: number[] = [];
    let last = performance.now();
    for (let index = 0; index < frameCount; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const now = performance.now();
      if (index >= 5) result.push(now - last);
      last = now;
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "ArrowRight",
          key: "ArrowRight",
          bubbles: true,
        }),
      );
    }
    window.dispatchEvent(
      new KeyboardEvent("keyup", {
        code: "ArrowRight",
        key: "ArrowRight",
        bubbles: true,
      }),
    );
    return result;
  }, count);
  return stats(frames);
}

/**
 * Simulates a real pointer drag (down, one move per frame, up) so the measured
 * path includes the camera input adapter, hover work and the DOM overlay.
 */
async function dragFrames(
  page: import("@playwright/test").Page,
  count = 120,
): Promise<FrameStats> {
  const frames = await page.evaluate(async (frameCount) => {
    const canvas = document.querySelector<HTMLCanvasElement>("canvas.codemap-canvas");
    if (!canvas) return [];
    const rect = canvas.getBoundingClientRect();
    let x = rect.left + rect.width * 0.45;
    const y = rect.top + rect.height * 0.55;
    const dispatch = (type: string, clientX: number, buttons: number): void => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          button: type === "pointerdown" ? 0 : type === "pointerup" ? 0 : -1,
          buttons,
          clientX,
          clientY: y,
        }),
      );
    };
    dispatch("pointerdown", x, 1);
    const result: number[] = [];
    let last = performance.now();
    for (let index = 0; index < frameCount; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      x += 3;
      if (x > rect.right - 24) x = rect.left + 24;
      dispatch("pointermove", x, 1);
      const now = performance.now();
      if (index >= 5) result.push(now - last);
      last = now;
    }
    dispatch("pointerup", x, 0);
    return result;
  }, count);
  return stats(frames);
}

async function idleFrames(
  page: import("@playwright/test").Page,
  count = 60,
): Promise<FrameStats> {
  const frames = await page.evaluate(async (frameCount) => {
    const result: number[] = [];
    let last = performance.now();
    for (let index = 0; index < frameCount; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const now = performance.now();
      if (index >= 5) result.push(now - last);
      last = now;
    }
    return result;
  }, count);
  return stats(frames);
}

test.describe("@perf performances", () => {
  test("démarrage et navigation 10k", async ({ page }) => {
    test.setTimeout(60_000);
    const startedAt = Date.now();
    await loadDemo(page, 10_000, "&renderer=graphics");
    const readyMs = Date.now() - startedAt;
    await collectGarbage(page);
    const beforeHeap = await heapMb(page);
    const idle = await idleFrames(page);
    const frames = await panFrames(page);
    const drag = await dragFrames(page);
    await collectGarbage(page);
    const afterHeap = await heapMb(page);

    test.info().annotations.push({
      type: "perf",
      description: JSON.stringify({ readyMs, beforeHeap, afterHeap, idle, frames, drag }),
    });
    console.info("perf 10k", { readyMs, beforeHeap, afterHeap, idle, frames, drag });

    expect(readyMs).toBeLessThan(15_000);
    expect(frames.frames).toBeGreaterThan(20);
    expect(frames.p95).toBeLessThan(50);
    expect(drag.frames).toBeGreaterThan(20);
    expect(drag.p95).toBeLessThan(50);
  });

  test("mémoire des fenêtres de lecture", async ({ page }) => {
    test.setTimeout(90_000);
    await loadDemo(page, 1_200);
    const queries = [
      "CanvasView",
      "ProjectTree",
      "CommandPalette",
      "SidePanel",
      "Toolbar",
      "Minimap",
      "Inspector",
      "SearchField",
    ];
    for (const query of queries) await openFileBySearch(page, query);

    await expect(readingDialogs(page)).toHaveCount(8);
    const readingEditors = page.locator(
      '[role="dialog"][aria-label^="Lecture de "] .cm-editor',
    );
    // Four visible windows keep at most four CodeMirror instances alive.
    await expect(readingEditors).toHaveCount(4);
    await collectGarbage(page);
    const beforeMinimize = await heapMb(page);

    const activeDialog = page.locator(
      '[role="dialog"][aria-label^="Lecture de "][data-active="true"]',
    );
    for (let index = 0; index < 4; index += 1) {
      await activeDialog
        .getByRole("button", { name: "Réduire la lecture" })
        .click();
    }
    await expect(readingEditors).toHaveCount(0);
    await collectGarbage(page);
    const minimizedHeap = await heapMb(page);

    await readingDock(page)
      .getByRole("button", { name: /^Ouvrir / })
      .first()
      .click();
    await expect(readingEditors).toHaveCount(1);

    test.info().annotations.push({
      type: "perf",
      description: JSON.stringify({ beforeMinimize, minimizedHeap }),
    });
    console.info("perf reading windows", { beforeMinimize, minimizedHeap });
  });

  test("démarrage 100k", async ({ page }) => {
    test.setTimeout(120_000);
    const startedAt = Date.now();
    await loadDemo(page, 100_000, "&renderer=graphics");
    const readyMs = Date.now() - startedAt;
    await collectGarbage(page);
    const heap = await heapMb(page);
    const idle = await idleFrames(page);
    const frames = await panFrames(page);

    const themeMs = await measureThemeSwitch(page);

    test.info().annotations.push({
      type: "perf",
      description: JSON.stringify({ readyMs, heap, idle, frames, themeMs }),
    });
    console.info("perf 100k", { readyMs, heap, idle, frames, themeMs });

    expect(readyMs).toBeLessThan(30_000);
    expect(frames.frames).toBeGreaterThan(20);
    expect(frames.p95).toBeLessThan(60);
  });

  test("démarrage et navigation 100k instancié", async ({ page }) => {
    test.setTimeout(120_000);
    const startedAt = Date.now();
    await loadDemo(page, 100_000, "&renderer=instanced");
    const readyMs = Date.now() - startedAt;
    await expect(page.locator("canvas.codemap-canvas")).toHaveAttribute(
      "data-renderer",
      "instanced",
    );
    await collectGarbage(page);
    const heap = await heapMb(page);
    const idle = await idleFrames(page);
    const frames = await panFrames(page);
    const themeMs = await measureThemeSwitch(page);

    test.info().annotations.push({
      type: "perf",
      description: JSON.stringify({ renderer: "instanced", readyMs, heap, idle, frames, themeMs }),
    });
    console.info("perf 100k instanced", { readyMs, heap, idle, frames, themeMs });

    expect(readyMs).toBeLessThan(30_000);
    expect(frames.frames).toBeGreaterThan(20);
    expect(frames.p95).toBeLessThan(60);
  });

  test("démarrage 500k instancié extrême", async ({ page }) => {
    test.skip(
      process.env.CODEMAP_PERF_EXTREME !== "1",
      "Définir CODEMAP_PERF_EXTREME=1 pour le test 500k instancié",
    );
    test.setTimeout(240_000);
    const startedAt = Date.now();
    await loadDemo(page, 500_000, "&renderer=instanced");
    const readyMs = Date.now() - startedAt;
    await collectGarbage(page);
    const heap = await heapMb(page);
    const idle = await idleFrames(page);
    const frames = await panFrames(page);

    test.info().annotations.push({
      type: "perf",
      description: JSON.stringify({ renderer: "instanced", readyMs, heap, idle, frames }),
    });
    console.info("perf 500k instanced", { readyMs, heap, idle, frames });

    expect(readyMs).toBeLessThan(60_000);
    expect(frames.frames).toBeGreaterThan(20);
    expect(frames.p95).toBeLessThan(80);
  });

  test("démarrage 500k extrême", async ({ page }) => {
    test.skip(
      process.env.CODEMAP_PERF_EXTREME !== "1",
      "Définir CODEMAP_PERF_EXTREME=1 pour le test 500k",
    );
    test.setTimeout(240_000);
    const startedAt = Date.now();
    await loadDemo(page, 500_000, "&renderer=graphics");
    const readyMs = Date.now() - startedAt;
    await collectGarbage(page);
    const heap = await heapMb(page);
    const idle = await idleFrames(page);
    const frames = await panFrames(page);

    test.info().annotations.push({
      type: "perf",
      description: JSON.stringify({ readyMs, heap, idle, frames }),
    });
    console.info("perf 500k", { readyMs, heap, idle, frames });

    expect(readyMs).toBeLessThan(60_000);
    expect(frames.frames).toBeGreaterThan(20);
    expect(frames.p95).toBeLessThan(80);
  });
});
