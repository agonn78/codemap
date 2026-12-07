import { describe, expect, it } from "vitest";
import { javascript } from "@codemirror/lang-javascript";
import { countLines, escapeHtml, highlightCodeToHtml, sliceLines } from "./highlight";

describe("static highlighting", () => {
  it("uses CodeMirror token classes for keywords and strings", () => {
    const language = javascript().language;
    const html = highlightCodeToHtml('const message = "hello";\n', language);
    expect(html).toContain('class="tok-keyword"');
    expect(html).toContain('class="tok-string"');
    expect(html).toContain("message");
    expect(html).not.toContain("<script");
  });

  it("escapes markup so source cannot inject HTML", () => {
    const html = highlightCodeToHtml('<img src=x onerror="alert(1)">', null);
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
    expect(escapeHtml("<b>&")).toBe("&lt;b&gt;&amp;");
  });

  it("falls back to escaped plain text without a language", () => {
    const html = highlightCodeToHtml("plain <text> & more", null);
    expect(html).toBe("plain &lt;text&gt; &amp; more");
  });

  it("slices and counts lines", () => {
    const text = "one\ntwo\nthree\nfour\n";
    expect(countLines(text)).toBe(4);
    expect(sliceLines(text, 2)).toBe("one\ntwo");
    expect(sliceLines(text, 10)).toBe(text);
    expect(countLines("single")).toBe(1);
    expect(countLines("")).toBe(0);
  });

  it("highlights multi-line constructs without breaking markup", () => {
    const language = javascript().language;
    const code = "/* a\nb */\nfunction run() {\n  return 1;\n}";
    const html = highlightCodeToHtml(code, language);
    expect(html).toContain('class="tok-comment"');
    expect((html.match(/<span/g) ?? []).length).toBe((html.match(/<\/span>/g) ?? []).length);
  });
});