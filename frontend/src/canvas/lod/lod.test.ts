import { describe, expect, it } from "vitest";
import { LOD_THRESHOLDS, lodForLevel, resolveLod } from "./lod";

describe("LOD profiles", () => {
  it("uses three distinct rendering strategies", () => {
    const far = resolveLod(LOD_THRESHOLDS.mid * 0.5);
    const mid = resolveLod((LOD_THRESHOLDS.mid + LOD_THRESHOLDS.near) / 2);
    const near = resolveLod(LOD_THRESHOLDS.near * 1.5);

    expect(far.level).toBe("far");
    expect(far.showFiles).toBe(false);
    expect(far.folderMaxDepth).toBe(1);
    expect(far.showFileLabels).toBe(false);

    expect(mid.level).toBe("mid");
    expect(mid.showFiles).toBe(true);
    expect(mid.showFileLabels).toBe(false);
    expect(mid.folderMaxDepth).toBeGreaterThan(1);

    expect(near.level).toBe("near");
    expect(near.showFiles).toBe(true);
    expect(near.showFileLabels).toBe(true);
    expect(near.folderLabelMaxDepth).toBeGreaterThanOrEqual(mid.folderLabelMaxDepth);
  });

  it("matches the explicit level profiles", () => {
    expect(lodForLevel("far").showFiles).toBe(false);
    expect(lodForLevel("mid").level).toBe("mid");
    expect(lodForLevel("near").showFileLabels).toBe(true);
  });

  it("changes only at the documented thresholds", () => {
    expect(resolveLod(LOD_THRESHOLDS.mid - 0.0001).level).toBe("far");
    expect(resolveLod(LOD_THRESHOLDS.mid).level).toBe("mid");
    expect(resolveLod(LOD_THRESHOLDS.near - 0.0001).level).toBe("mid");
    expect(resolveLod(LOD_THRESHOLDS.near).level).toBe("near");
  });
});
