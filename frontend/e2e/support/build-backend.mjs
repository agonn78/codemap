#!/usr/bin/env node
/**
 * Builds the Go binary used by the Playwright webServer entries.
 *
 * The UI must already be built into backend/internal/webui/dist by
 * `npm run build`; this script only compiles the backend and restores the
 * embed placeholder that Vite's emptyOutDir removes.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, "../..");
const repoDir = path.resolve(frontendDir, "..");
const backendDir = path.join(repoDir, "backend");
const embedDir = path.join(backendDir, "internal", "webui", "dist");
const binaryDir = path.join(tmpdir(), "codemap-e2e-bin");
const binaryName = process.platform === "win32" ? "codemap.exe" : "codemap";
const binaryPath = path.join(binaryDir, binaryName);

if (!existsSync(path.join(embedDir, "index.html"))) {
  console.error(
    "[e2e] backend/internal/webui/dist/index.html is missing. " +
      "Run this script through `npm run test:e2e` (which builds the UI first).",
  );
  process.exit(1);
}

mkdirSync(binaryDir, { recursive: true });
console.log("[e2e] building backend binary …");
execFileSync("go", ["build", "-o", binaryPath, "./cmd/codemap"], {
  cwd: backendDir,
  stdio: "inherit",
});
// Vite empties the embed directory; keep the tracked placeholder present.
writeFileSync(path.join(embedDir, ".keep"), "");
console.log(`[e2e] backend binary: ${binaryPath}`);
