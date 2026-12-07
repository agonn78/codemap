import { describe, expect, it } from "vitest";
import type { FileNode } from "../../types";
import { demoCodeFor } from "./demoCode";

function file(partial: Partial<FileNode> & { language: string; name: string }): FileNode {
  return {
    id: "f_demo",
    type: "file",
    path: "src/demo/" + partial.name,
    parentId: "d_demo",
    depth: 2,
    extension: "." + partial.name.split(".").pop(),
    kind: "other",
    size: 1024,
    ...partial,
  } as FileNode;
}

describe("demoCodeFor", () => {
  it("is deterministic for the same file", () => {
    const input = file({ language: "TypeScript", name: "service.ts" });
    expect(demoCodeFor(input)).toBe(demoCodeFor(input));
  });

  it("produces language-shaped content", () => {
    const cases: [string, string, string[]][] = [
      ["TypeScript", "service.ts", ["import", "export class", "async load"]],
      ["Python", "service.py", ["class Service", "def load", "return"]],
      ["Go", "service.go", ["package service", "func Normalize", "type Entry"]],
      ["PHP", "service.php", ["<?php", "namespace", "public function"]],
      ["Java", "Service.java", ["package demo", "public class", "public String load"]],
      ["Rust", "service.rs", ["pub struct", "pub fn normalize"]],
      ["C", "service.c", ["#include <stdio.h>", "typedef struct"]],
      ["SQL", "schema.sql", ["CREATE TABLE", "SELECT"]],
      ["Markdown", "guide.md", ["# guide", "## Overview"]],
      ["JSON", "data.json", ['"name"', '"items"']],
    ];
    for (const [language, name, needles] of cases) {
      const content = demoCodeFor(file({ language, name }));
      for (const needle of needles) {
        expect(content, language + " should contain " + needle).toContain(needle);
      }
      expect(content.split("\n").length).toBeGreaterThan(5);
    }
  });

  it("keeps JSON demo files parseable", () => {
    const content = demoCodeFor(file({ language: "JSON", name: "data.json" }));
    expect(() => JSON.parse(content)).not.toThrow();
  });

  it("falls back for unknown languages", () => {
    const content = demoCodeFor(file({ language: "Autre", name: "binary.bin" }));
    expect(content).toContain("Synthetic demo file");
  });
});