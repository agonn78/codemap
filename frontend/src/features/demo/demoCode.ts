import type { FileNode } from "../../types";

/**
 * Deterministic synthetic source for demo files. Demo datasets contain only
 * metadata; this generator gives every tile readable, language-appropriate
 * content without any disk access or backend request.
 */
export function demoCodeFor(file: FileNode): string {
  const seed = hash(file.id + "|" + file.path);
  const language = file.language ?? "Autre";
  const name = baseName(file.name);
  switch (language) {
    case "TypeScript":
    case "JavaScript":
      return javascriptCode(name, seed, language === "TypeScript");
    case "Python":
      return pythonCode(name, seed);
    case "Go":
      return goCode(name, seed);
    case "PHP":
      return phpCode(name, seed);
    case "C#":
      return csharpCode(name, seed);
    case "Java":
      return javaCode(name, seed);
    case "Rust":
      return rustCode(name, seed);
    case "C":
    case "C++":
      return cCode(name, seed, language);
    case "SQL":
      return sqlCode(name, seed);
    case "Markdown":
      return markdownCode(name, seed);
    case "JSON":
      return jsonCode(name, seed);
    case "YAML":
      return yamlCode(name, seed);
    case "HTML":
      return htmlCode(name, seed);
    case "CSS":
      return cssCode(name, seed);
    case "Shell":
    case "PowerShell":
      return shellCode(name, seed, language);
    default:
      return [`# ${file.path}`, "", `Synthetic demo file (${file.size} bytes).`, ""].join("\n");
  }
}

function javascriptCode(name: string, seed: number, typescript: boolean): string {
  const lines = [
    `// ${name} — synthetic demo module`,
    `import { readFile } from "node:fs/promises";`,
    "",
    `${typescript ? "export interface" : "//"} ${pascal(name)}Options {`,
    `  readonly id: string;`,
    `  readonly retries: number;`,
    `}`,
    "",
    `export class ${pascal(name)}Service {`,
    `  private readonly cache = new Map<string, string>();`,
    "",
    `  constructor(private readonly options: ${typescript ? pascal(name) + "Options" : "object"}) {}`,
    "",
    `  async load(key: string): Promise<string> {`,
    `    const cached = this.cache.get(key);`,
    `    if (cached !== undefined) return cached;`,
    `    const value = await readFile(\`./data/\${key}.json\`, "utf8");`,
    `    this.cache.set(key, value);`,
    `    return value;`,
    `  }`,
    "",
    `  async run(): Promise<number> {`,
    `    let total = 0;`,
    `    for (let index = 0; index < this.options.retries; index += 1) {`,
    `      const value = await this.load("item-" + (${seed} + index));`,
    `      total += value.length;`,
    `    }`,
    `    return total;`,
    `  }`,
    `}`,
    "",
    `export function ${camel(name)}(input: string): string {`,
    `  return input.trim().replaceAll(" ", "-").toLowerCase();`,
    `}`,
    "",
  ];
  for (let index = 0; index < 20; index++) {
    lines.push(`export const ${camel(name)}Value${index} = (${seed} + ${index}) % 997;`);
  }
  return lines.join("\n");
}

function pythonCode(name: string, seed: number): string {
  const lines = [
    `"""${name} — synthetic demo module."""`,
    "from dataclasses import dataclass",
    "",
    "",
    "@dataclass",
    `class ${pascal(name)}:`,
    "    name: str",
    "    retries: int = 3",
    "",
    "    def normalize(self) -> str:",
    '        return self.name.strip().lower().replace(" ", "-")',
    "",
    "",
    `class ${pascal(name)}Service:`,
    "    def __init__(self, retries: int = 3) -> None:",
    "        self.retries = retries",
    "        self.cache = {}",
    "",
    "    def load(self, key: str) -> str:",
    "        if key in self.cache:",
    "            return self.cache[key]",
    '        value = f"{key}:{len(key)}"',
    "        self.cache[key] = value",
    "        return value",
    "",
    "    def run(self) -> int:",
    "        total = 0",
    "        for index in range(self.retries):",
    `            total += len(self.load(f"item-{${seed} + index}"))`,
    "        return total",
    "",
  ];
  for (let index = 0; index < 24; index++) {
    lines.push(`CONSTANT_${index} = (${seed} + ${index}) % 997`);
  }
  return lines.join("\n");
}

function goCode(name: string, seed: number): string {
  const lines = [
    `// Package ${camel(name)} is a synthetic demo.`,
    `package ${camel(name)}`,
    "",
    "import (",
    '\t"fmt"',
    '\t"strings"',
    ")",
    "",
    "type Entry struct {",
    "\tName  string",
    "\tScore int",
    "}",
    "",
    "func Normalize(input string) string {",
    '\treturn strings.ToLower(strings.TrimSpace(input))',
    "}",
    "",
    "func Build(input string, retries int) []Entry {",
    "\tentries := make([]Entry, 0, retries)",
    "\tfor index := 0; index < retries; index++ {",
    '\t\tentries = append(entries, Entry{Name: fmt.Sprintf("item-%d", index), Score: index})',
    "\t}",
    "\treturn entries",
    "}",
    "",
  ];
  for (let index = 0; index < 20; index++) {
    lines.push(
      `func Value${index}() int { return (${seed} + ${index}) % 997 }`,
      "",
    );
  }
  return lines.join("\n");
}

function phpCode(name: string, seed: number): string {
  return [
    "<?php",
    `namespace App\\Demo\\${pascal(name)};`,
    "",
    `class ${pascal(name)}Service`,
    "{",
    "    private array $cache = [];",
    "",
    "    public function load(string $key): string",
    "    {",
    "        if (isset($this->cache[$key])) {",
    "            return $this->cache[$key];",
    "        }",
    `        $value = $key . ':' . (${seed} + strlen($key));`,
    "        $this->cache[$key] = $value;",
    "        return $value;",
    "    }",
    "",
    "    public function run(int $retries): int",
    "    {",
    "        $total = 0;",
    "        for ($index = 0; $index < $retries; $index++) {",
    "            $total += strlen($this->load('item-' . $index));",
    "        }",
    "        return $total;",
    "    }",
    "}",
    "",
  ].join("\n");
}

function csharpCode(name: string, seed: number): string {
  return [
    "using System;",
    "using System.Collections.Generic;",
    "",
    `namespace Demo.${pascal(name)};`,
    "",
    `public sealed class ${pascal(name)}Service`,
    "{",
    "    private readonly Dictionary<string, string> cache = new();",
    "",
    "    public string Load(string key)",
    "    {",
    "        if (cache.TryGetValue(key, out var cached)) return cached;",
    `        var value = $"{key}:{${seed} + key.Length}";`,
    "        cache[key] = value;",
    "        return value;",
    "    }",
    "",
    "    public int Run(int retries)",
    "    {",
    "        var total = 0;",
    "        for (var index = 0; index < retries; index++)",
    "        {",
    '            total += Load($"item-{index}").Length;',
    "        }",
    "        return total;",
    "    }",
    "}",
    "",
  ].join("\n");
}

function javaCode(name: string, seed: number): string {
  return [
    `package demo.${camel(name)};`,
    "",
    "import java.util.HashMap;",
    "import java.util.Map;",
    "",
    `public class ${pascal(name)}Service {`,
    "    private final Map<String, String> cache = new HashMap<>();",
    "",
    "    public String load(String key) {",
    "        String cached = cache.get(key);",
    "        if (cached != null) return cached;",
    `        String value = key + ":" + (${seed} + key.length());`,
    "        cache.put(key, value);",
    "        return value;",
    "    }",
    "",
    "    public int run(int retries) {",
    "        int total = 0;",
    "        for (int index = 0; index < retries; index++) {",
    '            total += load("item-" + index).length();',
    "        }",
    "        return total;",
    "    }",
    "}",
    "",
  ].join("\n");
}

function rustCode(name: string, seed: number): string {
  return [
    `// ${name} — synthetic demo module`,
    "use std::collections::HashMap;",
    "",
    "pub struct Entry {",
    "    pub name: String,",
    "    pub score: u32,",
    "}",
    "",
    "pub fn normalize(input: &str) -> String {",
    "    input.trim().to_lowercase().replace(' ', \"-\")",
    "}",
    "",
    `pub fn value(index: u32) -> u32 { (${seed} + index) % 997 }`,
    "",
  ].join("\n");
}

function cCode(name: string, seed: number, language: string): string {
  const guard = name.toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const lines = [
    `/* ${name} — synthetic demo (${language}) */`,
    "#include <stdio.h>",
    "#include <string.h>",
    "",
    `#ifndef ${guard}_H`,
    `#define ${guard}_H`,
    "",
    "typedef struct {",
    "    const char *name;",
    "    int score;",
    "} Entry;",
    "",
    "static int score_of(const char *value) {",
    `    return (int)strlen(value) + ${seed % 97};`,
    "}",
    "",
    `#endif /* ${guard}_H */`,
    "",
  ];
  for (let index = 0; index < 20; index++) {
    lines.push(`int value_${index}(void) { return (${seed} + ${index}) % 997; }`);
  }
  return lines.join("\n");
}

function sqlCode(name: string, seed: number): string {
  return [
    `-- ${name} — synthetic demo schema`,
    `CREATE TABLE ${camel(name)}_items (`,
    "    id INTEGER PRIMARY KEY,",
    "    name TEXT NOT NULL,",
    "    score INTEGER NOT NULL DEFAULT 0",
    ");",
    "",
    "CREATE INDEX idx_items_score ON " + camel(name) + "_items(score);",
    "",
    "SELECT id, name, score",
    `FROM ${camel(name)}_items`,
    `WHERE score >= ${seed % 100}`,
    "ORDER BY score DESC",
    "LIMIT 25;",
    "",
  ].join("\n");
}

function markdownCode(name: string, seed: number): string {
  return [
    `# ${name}`,
    "",
    "Synthetic demo document generated for the inline code map.",
    "",
    "## Overview",
    "",
    `- Module id: \`${seed}\``,
    "- Status: active",
    "- Owner: platform",
    "",
    "## Usage",
    "",
    "```ts",
    `import { ${camel(name)} } from "./${camel(name)}";`,
    "```",
    "",
    "> Content is deterministic and never read from disk in demo mode.",
    "",
  ].join("\n");
}

function jsonCode(name: string, seed: number): string {
  return [
    "{",
    `  "name": "${camel(name)}",`,
    `  "seed": ${seed},`,
    '  "enabled": true,',
    '  "tags": ["demo", "inline", "map"],',
    '  "limits": { "retries": 3, "timeoutMs": 2500 },',
    '  "items": [',
    "    { \"id\": 1, \"score\": 12 },",
    "    { \"id\": 2, \"score\": 34 },",
    "    { \"id\": 3, \"score\": 56 }",
    "  ]",
    "}",
    "",
  ].join("\n");
}

function yamlCode(name: string, seed: number): string {
  return [
    `name: ${camel(name)}`,
    `seed: ${seed}`,
    "enabled: true",
    "modules:",
    "  - api",
    "  - worker",
    "  - ui",
    "limits:",
    "  retries: 3",
    "  timeoutMs: 2500",
    "",
  ].join("\n");
}

function htmlCode(name: string, seed: number): string {
  return [
    "<!doctype html>",
    `<html lang="fr">`,
    "  <head>",
    '    <meta charset="utf-8" />',
    `    <title>${name}</title>`,
    "  </head>",
    "  <body>",
    `    <main data-seed="${seed}">`,
    `      <h1>${name}</h1>`,
    "      <p>Synthetic demo page.</p>",
    "    </main>",
    "  </body>",
    "</html>",
    "",
  ].join("\n");
}

function cssCode(name: string, seed: number): string {
  return [
    `/* ${name} — synthetic demo styles */`,
    ":root {",
    `  --seed: ${seed};`,
    "  --accent: #8ab4ff;",
    "  --background: #0b0e13;",
    "}",
    "",
    ".card {",
    "  display: flex;",
    "  flex-direction: column;",
    "  gap: 6px;",
    "  padding: 12px;",
    "  color: #c3d0df;",
    "  background: var(--background);",
    "  border: 1px solid #1b2634;",
    "}",
    "",
  ].join("\n");
}

function shellCode(name: string, seed: number, language: string): string {
  if (language === "PowerShell") {
    return [
      `# ${name} — synthetic demo script`,
      "param(",
      "    [string]$Root = '.',",
      "    [int]$Retries = 3",
      ")",
      "",
      "function Get-Score {",
      "    param([string]$Value)",
      `    return $Value.Length + ${seed % 97}`,
      "}",
      "",
      "for ($index = 0; $index -lt $Retries; $index++) {",
      '    Write-Output ("item-" + $index + " -> " + (Get-Score "value"))',
      "}",
      "",
    ].join("\n");
  }
  return [
    "#!/usr/bin/env bash",
    `# ${name} — synthetic demo script`,
    "set -euo pipefail",
    "",
    "root=\"${1:-.}\"",
    `seed=${seed}`,
    "",
    "score() {",
    "  local value=\"$1\"",
    "  echo $(( ${#value} + seed % 997 ))",
    "}",
    "",
    "for index in $(seq 0 2); do",
    "  echo \"item-$index -> $(score \"value\")\"",
    "done",
    "",
  ].join("\n");
}

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return Math.abs(result) % 100000;
}

function baseName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function pascal(value: string): string {
  const parts = value.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
  return /^[A-Za-z]/.test(joined) ? joined : "Demo" + joined;
}

function camel(value: string): string {
  const pascalValue = pascal(value);
  return pascalValue.charAt(0).toLowerCase() + pascalValue.slice(1);
}