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
import { createServer } from "node:http";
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

// Local llama-server double for deterministic AI Explain tests. It exposes
// only the tiny /health and OpenAI-compatible chat surface CodeMap uses.
const fakeAI = createServer((request, response) => {
  if (request.url === "/health") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end('{"status":"ok"}');
    return;
  }
  if (request.url !== "/v1/chat/completions") {
    response.writeHead(404);
    response.end();
    return;
  }
  request.resume();
  request.on("end", () => {
    const text = [
      "## Résumé",
      "Le fichier est le point d'entrée du programme de démonstration.",
      "",
      "## Fonctionnement",
      "Il initialise le service et délègue le travail aux modules voisins.",
      "",
      "## Responsabilités",
      "- Démarrer le programme.",
      "- Appeler les fonctions utilitaires.",
      "",
      "## Dépendances",
      "- Les imports détectés par CodeMap.",
      "",
      "## Architecture",
      "Ce fichier se situe à la racine du module principal.",
      "",
      "## Points importants",
      "- Vérifier les erreurs au démarrage.",
      "",
      "## Limites",
      "Analyse de démonstration, contexte volontairement limité.",
      "",
    ].join("\n");
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    for (const token of text.match(/[^\n]*\n|[^\n]+/g) ?? []) {
      response.write(
        "data: " +
          JSON.stringify({ choices: [{ delta: { content: token } }] }) +
          "\n\n",
      );
    }
    response.write("data: [DONE]\n\n");
    response.end();
  });
});
await new Promise((resolve) => fakeAI.listen(0, "127.0.0.1", resolve));
const aiPort = fakeAI.address().port;
console.log("[e2e] fake llama-server on 127.0.0.1:" + aiPort);

let root = null;
if (useFixture) {
  root = createGitFixture(path.join(runDir, "fixture-repo"));
}

const args = [
  "--open=false",
  `--addr=127.0.0.1:${port}`,
  `--data=${dataPath}`,
  "--resume=false",
  `--ai-endpoint=http://127.0.0.1:${aiPort}`,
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
  fakeAI.close();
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
  mkdirSync(path.join(dir, "include"), { recursive: true });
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
  // C fixture: exercises include resolution, source/header pairing and the
  // Relations mode. Keep the graph small and deterministic.
  writeFileSync(
    path.join(dir, "include", "util.h"),
    ["#ifndef UTIL_H", "#define UTIL_H", "int util_add(int a, int b);", "#endif", ""].join("\n"),
  );
  writeFileSync(
    path.join(dir, "src", "example.h"),
    [
      "#ifndef EXAMPLE_H",
      "#define EXAMPLE_H",
      '#include <util.h>',
      "int example_value(void);",
      "#endif",
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(dir, "src", "example.c"),
    [
      '#include "example.h"',
      "",
      "int example_value(void) {",
      "  return util_add(20, 22);",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(dir, "src", "main.c"),
    [
      '#include "example.h"',
      "",
      "int main(void) {",
      "  return example_value();",
      "}",
      "",
    ].join("\n"),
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
