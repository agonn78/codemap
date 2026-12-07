import { describe, expect, it } from "vitest";
import { zoomActionForKey } from "./keyboardZoom";

describe("keyboard zoom", () => {
  it("zooms in with plus, equals and PageUp", () => {
    expect(zoomActionForKey("+")).toBe("in");
    expect(zoomActionForKey("=")).toBe("in");
    expect(zoomActionForKey("PageUp")).toBe("in");
  });

  it("zooms out with minus and PageDown", () => {
    expect(zoomActionForKey("-")).toBe("out");
    expect(zoomActionForKey("PageDown")).toBe("out");
  });

  it("ignores unrelated keys", () => {
    expect(zoomActionForKey("ArrowUp")).toBeNull();
    expect(zoomActionForKey("F")).toBeNull();
  });
});
