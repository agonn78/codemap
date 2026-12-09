import { describe, expect, it } from "vitest";
import { FrameDiagnostics } from "./FrameDiagnostics";

describe("FrameDiagnostics", () => {
  it("reports percentiles and missed-vsync counters", () => {
    const diagnostics = new FrameDiagnostics();
    for (const delta of [10, 12, 16, 17, 20, 34, 50]) diagnostics.frame(delta);

    const snapshot = diagnostics.snapshot();
    expect(snapshot.frames).toBe(7);
    expect(snapshot.p50).toBe(17);
    expect(snapshot.p95).toBe(50);
    expect(snapshot.p99).toBe(50);
    expect(snapshot.max).toBe(50);
    expect(snapshot.over16).toBe(4);
    expect(snapshot.over33).toBe(2);
    diagnostics.destroy();
  });

  it("smooths phases and resets every counter", () => {
    const diagnostics = new FrameDiagnostics();
    diagnostics.frame(16);
    diagnostics.phase("cull", 2);
    diagnostics.phase("cull", 4);
    expect(diagnostics.snapshot().phases.cull).toBeCloseTo(2.4);

    diagnostics.reset();
    const snapshot = diagnostics.snapshot();
    expect(snapshot.frames).toBe(0);
    expect(snapshot.phases.cull).toBe(0);
    diagnostics.destroy();
  });
});
