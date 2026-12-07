export function formatBytes(bytes: number): string {
  if (bytes < 1_024) return bytes + " o";
  const units = ["Ko", "Mo", "Go"];
  let value = bytes / 1_024;
  let unit = 0;
  while (value >= 1_024 && unit < units.length - 1) {
    value /= 1_024;
    unit += 1;
  }
  return (
    value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 }) +
    " " +
    (units[unit] ?? "Ko")
  );
}

export function formatNumber(value: number): string {
  return value.toLocaleString("fr-FR");
}
