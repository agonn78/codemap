import type { LodLevel, LodProfile } from "../../types";

export const LOD_THRESHOLDS = {
  mid: 0.22,
  near: 0.68,
} as const;

// Shared immutable profiles: resolveLod runs on every rendered frame during
// navigation, so returning a stable object avoids one allocation per frame.
const FAR_PROFILE: LodProfile = {
  level: "far",
  showFiles: false,
  showFileLabels: false,
  folderMaxDepth: 1,
  folderLabelMaxDepth: 1,
  label: "Vue d'ensemble",
};

const MID_PROFILE: LodProfile = {
  level: "mid",
  showFiles: true,
  showFileLabels: false,
  folderMaxDepth: 64,
  // Labels are filtered by their rendered size and collision grid instead of
  // an arbitrary depth cap.
  folderLabelMaxDepth: 64,
  label: "Structure",
};

const NEAR_PROFILE: LodProfile = {
  level: "near",
  showFiles: true,
  showFileLabels: true,
  folderMaxDepth: 64,
  folderLabelMaxDepth: 64,
  label: "Détail",
};

export function resolveLod(zoom: number): LodProfile {
  if (zoom < LOD_THRESHOLDS.mid) return FAR_PROFILE;
  if (zoom < LOD_THRESHOLDS.near) return MID_PROFILE;
  return NEAR_PROFILE;
}

export function lodForLevel(level: LodLevel): LodProfile {
  switch (level) {
    case "far":
      return resolveLod(0);
    case "mid":
      return resolveLod(0.4);
    case "near":
      return resolveLod(1);
  }
}
