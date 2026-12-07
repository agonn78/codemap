import type { LodLevel, LodProfile } from "../../types";

export const LOD_THRESHOLDS = {
  mid: 0.22,
  near: 0.68,
} as const;

export function resolveLod(zoom: number): LodProfile {
  if (zoom < LOD_THRESHOLDS.mid) {
    return {
      level: "far",
      showFiles: false,
      showFileLabels: false,
      folderMaxDepth: 1,
      folderLabelMaxDepth: 1,
      label: "Vue d'ensemble",
    };
  }

  if (zoom < LOD_THRESHOLDS.near) {
    return {
      level: "mid",
      showFiles: true,
      showFileLabels: false,
      folderMaxDepth: 64,
      folderLabelMaxDepth: 3,
      label: "Structure",
    };
  }

  return {
    level: "near",
    showFiles: true,
    showFileLabels: true,
    folderMaxDepth: 64,
    folderLabelMaxDepth: 64,
    label: "Détail",
  };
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
