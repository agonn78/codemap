import { describe, expect, it } from "vitest";
import {
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_CODE_LINE_HEIGHT,
  codeFontStack,
  sanitizeCodeFontId,
  sanitizeCodeFontSize,
  sanitizeCodeLineHeight,
  sanitizeCustomFontFamily,
} from "./codeTypography";

describe("code typography", () => {
  it("clamps font size and line height", () => {
    expect(sanitizeCodeFontSize(4)).toBe(10);
    expect(sanitizeCodeFontSize(30)).toBe(20);
    expect(sanitizeCodeFontSize(13.26)).toBe(13.5);
    expect(sanitizeCodeFontSize("16")).toBe(DEFAULT_CODE_FONT_SIZE);
    expect(sanitizeCodeLineHeight(0.5)).toBe(1.3);
    expect(sanitizeCodeLineHeight(3)).toBe(2);
    expect(sanitizeCodeLineHeight(1.666)).toBe(1.67);
    expect(sanitizeCodeLineHeight(undefined)).toBe(DEFAULT_CODE_LINE_HEIGHT);
  });

  it("validates font identifiers and custom families", () => {
    expect(sanitizeCodeFontId("jetbrains")).toBe("jetbrains");
    expect(sanitizeCodeFontId("unknown")).toBe("system");
    expect(sanitizeCustomFontFamily("  Ma Mono; } bad  ")).toBe("Ma Mono  bad");
    expect(sanitizeCustomFontFamily(null)).toBe("");
  });

  it("builds a fallback stack", () => {
    expect(codeFontStack("jetbrains", "")).toContain("JetBrains Mono");
    expect(codeFontStack("custom", "Ma Mono")).toContain("Ma Mono");
    expect(codeFontStack("custom", "")).toContain("SFMono-Regular");
  });
});
