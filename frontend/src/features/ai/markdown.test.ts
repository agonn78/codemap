import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";

describe("AI markdown", () => {
  it("parses headings, paragraphs, lists and code", () => {
    const blocks = parseMarkdown(
      "## Résumé\nUne phrase.\n\n- point A\n- point B\n\n1. étape\n2. suite\n\n```go\nfunc main() {}\n```",
    );
    expect(blocks[0]).toEqual({ type: "heading", level: 2, text: "Résumé" });
    expect(blocks[1]).toEqual({ type: "paragraph", text: "Une phrase." });
    expect(blocks[2]).toEqual({ type: "list", ordered: false, items: ["point A", "point B"] });
    expect(blocks[3]).toEqual({ type: "list", ordered: true, items: ["étape", "suite"] });
    expect(blocks[4]).toEqual({ type: "code", lang: "go", text: "func main() {}" });
  });

  it("keeps unclosed code fences and plain text", () => {
    const blocks = parseMarkdown("Texte\n```\ncode");
    expect(blocks[0]).toEqual({ type: "paragraph", text: "Texte" });
    expect(blocks[1]).toEqual({ type: "code", lang: "", text: "code" });
  });
});
