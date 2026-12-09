import type { AIBackend } from "../types";

const BACKEND_LABELS: Record<string, string> = {
  auto: "Auto",
  cpu: "CPU",
  cuda: "CUDA",
  vulkan: "Vulkan",
  metal: "Metal",
  rocm: "ROCm",
  hip: "HIP",
  directml: "DirectML",
};

/** Human label for a backend identifier, without claiming it is active. */
export function formatBackend(value: string | undefined): string {
  if (!value) return "—";
  const key = value.trim().toLowerCase();
  return BACKEND_LABELS[key] ?? value.toUpperCase();
}

export function backendFromSettings(value: AIBackend | undefined): AIBackend {
  return value ?? "auto";
}

export function formatBackendSource(
  source: string | undefined,
  bundled: boolean,
): string {
  if (bundled) return "Fourni avec CodeMap";
  switch (source) {
    case "bundled":
      return "Fourni avec CodeMap";
    case "configured":
      return "Configuration";
    case "path":
      return "Chemin personnalisé";
    case "external":
      return "Serveur externe";
    default:
      return source ? source : "Interne";
  }
}

/** Short French timestamp for metrics, or an em dash when unknown. */
export function formatTimestamp(value: string | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function formatRate(value: number | undefined): string {
  if (!value || value <= 0 || !Number.isFinite(value)) return "—";
  return value.toFixed(1) + " tok/s";
}

export function formatMilliseconds(value: number | undefined): string {
  if (!value || value <= 0 || !Number.isFinite(value)) return "—";
  return Math.round(value) + " ms";
}
