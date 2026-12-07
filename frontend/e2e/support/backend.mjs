#!/usr/bin/env node
/**
 * Launches one CodeMap backend for Playwright.
 *
 * Every invocation gets a fresh temporary data directory (SQLite preferences,
 * project list, index) so tests never inherit local state or touch the real
 * CodeMap profile. With --git-fixture, a small deterministic Git repository is
 * created and passed via --root for project/Git Intelligence tests.
 */
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(here, "../../..");
const backendDir = path.join(repoDir, "backend");
const binaryName = process.platform === "win32" ? "codemap.exe" : "codemap";
const binaryPath = path.join(tmpdir(), "codemap-e2e-bin", binaryName);

const argv = process.argv.slice(2);
function option(name) {
  const index = argv.indexOf(name);
  if (index < 0) return null;
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) {
    console.error(`[e2e] missing value for ${name}`);
    process.exit(1);
  }
  return value;
}

const port = option("--port") ?? "8091";
const useFixture = argv.includes("--git-fixture");
const runDir = mkdtempSync(path.join(tmpdir(), `codemap-e2e-${port}-`));
const dataPath = path.join(runDir, "codemap.db");

if (!existsSync(binaryPath)) {
  console.error(
    `[e2e] missing backend binary at ${binaryPath}. Run ` +
      "\"npm run test:e2e\" (it builds the UI and the Go binary first).",
  );
  process.exit(1);
}

let root = null;
if (useFixture) {
  root = createGitFixture(path.join(runDir, "fixture-repo"));
}

const args = [
  "--open=false",
  `--addr=127.0.0.1:${port}`,
  `--data=${dataPath}`,
  "--resume=false",
];
if (root) args.push(`--root=${root}`);

console.log(`[e2e] codemap on 127.0.0.1:${port}${root ? " (fixture " + root + ")" : ""}`);
const child = spawn(binaryPath, args, {
  cwd: backendDir,
  stdio: "inherit",
  env: { ...process.env, CODEMAP_E2E: "1" },
});

const stop = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));
child.on("error", (error) => {
  console.error("[e2e] cannot start the backend:", error);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  // Best-effort cleanup of the throwaway SQLite data and fixture repository.
  try {
    rmSync(runDir, { recursive: true, force: true });
  } catch {
    // The OS will reclaim the temporary directory if a file is still locked.
  }
  if (signal) process.exit(0);
  process.exit(code ?? 0);
});

/**
 * Deterministic small repository: committed baseline, then one modified file.
 * Fixed author/date keep commit hashes stable between runs.
 */
function createGitFixture(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, "src"), { recursive: true });
  mkdirSync(path.join(dir, "docs"), { recursive: true });

  writeFileSync(
    path.join(dir, "README.md"),
    "# CodeMap E2E fixture\n\nSmall deterministic repository for Git tests.\n",
  );
  writeFileSync(
    path.join(dir, "src", "main.go"),
    [
      "package main",
      "",
      'import "fmt"',
      "",
      "func main() {",
      '\tfmt.Println("codemap e2e fixture")',
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(dir, "src", "util.ts"),
    [
      "export function greeting(name: string): string {",
      "  return `Hello, ${name}`;",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(dir, "docs", "guide.md"),
    "# Guide\n\nFixture documentation used by the accessibility audit.\n",
  );
  writeFileSync(path.join(dir, ".gitignore"), "node_modules/\ndist/\n");

  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "CodeMap E2E",
    GIT_AUTHOR_EMAIL: "e2e@example.invalid",
    GIT_COMMITTER_NAME: "CodeMap E2E",
    GIT_COMMITTER_EMAIL: "e2e@example.invalid",
    GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
    GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z",
  };
  const git = (...args) => {
    execFileSync("git", args, { cwd: dir, env, stdio: "ignore" });
  };

  try {
    git("init", "-b", "main");
    git("add", ".");
    git("commit", "-m", "fixture: initial import");
    appendFileSync(path.join(dir, "src", "main.go"), "// E2E: working tree change\n");
  } catch (error) {
    // Hosts without Git still get a valid project; the Git spec asserts the
    // documented "no repository" state instead of failing hard.
    console.warn("[e2e] Git fixture unavailable:", error.message);
  }
  return dir;
}
