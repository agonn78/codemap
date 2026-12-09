const FONT_FAMILY = '"Segoe UI", "Inter", system-ui, sans-serif';

const FONT_SPECS = {
  folder: '600 13px ' + FONT_FAMILY,
  meta: '400 10.5px ' + FONT_FAMILY,
  file: '500 11.5px ' + FONT_FAMILY,
} as const;

export type LabelFont = keyof typeof FONT_SPECS;

let context: CanvasRenderingContext2D | null | undefined;

function measureContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  if (typeof document === "undefined") {
    context = null;
    return context;
  }
  const canvas = document.createElement("canvas");
  context = canvas.getContext("2d");
  return context;
}

/** Fits a single-line label into a pixel width, preserving the file name tail. */
export function fitLabel(value: string, maxWidth: number, font: LabelFont): string {
  if (!value || maxWidth < 12) return "";
  const ctx = measureContext();
  if (!ctx) {
    const approximate = Math.max(1, Math.floor(maxWidth / (font === "meta" ? 5.5 : 6.4)));
    return value.length <= approximate ? value : value.slice(0, Math.max(1, approximate - 1)) + "…";
  }

  ctx.font = FONT_SPECS[font];
  if (ctx.measureText(value).width <= maxWidth) return value;

  let low = 1;
  let high = value.length;
  let best = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const candidate = value.slice(0, middle) + "…";
    if (ctx.measureText(candidate).width <= maxWidth) {
      best = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best > 0 ? value.slice(0, best) + "…" : "…";
}
