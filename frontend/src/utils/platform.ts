export type Platform = "mac" | "windows" | "linux" | "other";

type NavigatorWithUAData = Navigator & {
  readonly userAgentData?: { readonly platform?: string };
};

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const uaData = (navigator as NavigatorWithUAData).userAgentData;
  const raw = (uaData?.platform || navigator.platform || navigator.userAgent || "").toLowerCase();
  if (raw.includes("mac")) return "mac";
  if (raw.includes("win")) return "windows";
  if (raw.includes("linux") || raw.includes("x11")) return "linux";
  return "other";
}

export const PLATFORM: Platform = detectPlatform();
export const IS_MAC = PLATFORM === "mac";
export const IS_WINDOWS = PLATFORM === "windows";
const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
export const IS_SAFARI =
  typeof navigator !== "undefined" &&
  navigator.vendor === "Apple Computer, Inc." &&
  !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
export const MOD_LABEL = IS_MAC ? "⌘" : "Ctrl";
export const ALT_LABEL = IS_MAC ? "⌥" : "Alt";
export const SHIFT_LABEL = IS_MAC ? "⇧" : "Maj";
export const MOD_NAME = IS_MAC ? "Commande" : "Ctrl";
export const REVEAL_LABEL = IS_MAC
  ? "Révéler dans le Finder"
  : IS_WINDOWS
    ? "Afficher dans l'Explorateur"
    : "Ouvrir le dossier";