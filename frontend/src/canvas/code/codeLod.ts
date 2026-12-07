export type CodeMode = "none" | "snippet" | "lines" | "read";

export interface CodeSurfacePlan {
  readonly mode: Exclude<CodeMode, "none">;
  /** Maximum source lines the surface can display. */
  readonly maxLines: number;
  readonly lineNumbers: boolean;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly headerHeight: number;
  /** True when the surface may capture wheel/scroll from the map. */
  readonly interactive: boolean;
  /** Micro preview: no header, tiny code, used for otherwise unreadable tiles. */
  readonly compact?: boolean;
}

export interface ViewportCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export interface ScreenBox {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WorldBox {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly kind?: "file" | "folder";
}

/**
 * Screen-size driven LOD. Screen pixels are the honest criterion: the same
 * zoom shows far fewer files on a small window, and the code must never be
 * drawn at unreadable sizes.
 */
export function planCodeSurface(
  width: number,
  height: number,
  options: { readonly selected?: boolean; readonly expanded?: boolean } = {},
): CodeSurfacePlan | null {
  const selected = options.selected === true;
  if (options.expanded === true && selected) {
    return {
      mode: "read",
      maxLines: 400,
      lineNumbers: true,
      fontSize: 13,
      lineHeight: 18,
      headerHeight: 26,
      interactive: true,
    };
  }
  if (width < 96 || height < 34) {
    if (width >= 24 && height >= 10) {
      const fontSize = width >= 48 ? 6 : 5;
      const lineHeight = 6;
      const rows = Math.floor(height / lineHeight);
      return {
        mode: "snippet",
        maxLines: clamp(rows, 1, 4),
        lineNumbers: false,
        fontSize,
        lineHeight,
        headerHeight: 0,
        interactive: false,
        compact: true,
      };
    }
    return null;
  }

  if (selected && width >= 460 && height >= 300) {
    return {
      mode: "read",
      maxLines: 400,
      lineNumbers: true,
      fontSize: 13,
      lineHeight: 18,
      headerHeight: 26,
      interactive: true,
    };
  }
  if (width >= 340 && height >= 150) {
    const rows = Math.floor((height - 22) / 12);
    return {
      mode: "lines",
      maxLines: clamp(rows, 4, 56),
      lineNumbers: width >= 300,
      fontSize: 10.5,
      lineHeight: 12,
      headerHeight: 18,
      interactive: false,
    };
  }
  if (width >= 150 && height >= 56) {
    const rows = Math.floor((height - 16) / 11);
    return {
      mode: "lines",
      maxLines: clamp(rows, 3, 18),
      lineNumbers: width >= 240,
      fontSize: 9.5,
      lineHeight: 11,
      headerHeight: 15,
      interactive: false,
    };
  }
  const rows = Math.floor((height - 14) / 10);
  if (rows < 2) return null;
  return {
    mode: "snippet",
    maxLines: clamp(rows, 2, 10),
    lineNumbers: false,
    fontSize: 9,
    lineHeight: 10,
    headerHeight: 13,
    interactive: false,
  };
}

export function worldToScreenBox(box: WorldBox, camera: ViewportCamera): ScreenBox {
  return {
    id: box.id,
    x: (box.x - camera.x) * camera.zoom + camera.viewportWidth / 2,
    y: (box.y - camera.y) * camera.zoom + camera.viewportHeight / 2,
    width: box.width * camera.zoom,
    height: box.height * camera.zoom,
  };
}

export function intersectsViewport(box: ScreenBox, camera: ViewportCamera, margin = 0): boolean {
  return (
    box.x + box.width >= -margin &&
    box.y + box.height >= -margin &&
    box.x <= camera.viewportWidth + margin &&
    box.y <= camera.viewportHeight + margin
  );
}

export interface CodeTile extends ScreenBox {
  readonly index: number;
  readonly plan: CodeSurfacePlan;
}

/**
 * Chooses which visible files deserve a code surface. Selection wins, then the
 * largest tiles, and the count is hard-capped so a dense folder can never
 * create hundreds of DOM surfaces.
 */
export function selectCodeTiles(
  files: readonly WorldBox[],
  camera: ViewportCamera,
  options: {
    readonly selectedId?: string | null;
    readonly expandedId?: string | null;
    readonly maxSurfaces?: number;
  } = {},
): CodeTile[] {
  const maxSurfaces = clamp(options.maxSurfaces ?? 36, 1, 64);
  const selectedId = options.selectedId ?? null;
  const expandedId = options.expandedId ?? null;
  const candidates: { tile: CodeTile; area: number; selected: boolean }[] = [];

  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    if (!file) continue;
    if (file.kind && file.kind !== "file") continue;
    const screen = worldToScreenBox(file, camera);
    if (!intersectsViewport(screen, camera, 8)) continue;
    const plan = planCodeSurface(screen.width, screen.height, {
      selected: file.id === selectedId,
      expanded: file.id === expandedId,
    });
    if (!plan) continue;
    const tile: CodeTile = { ...screen, index, plan };
    candidates.push({
      tile,
      area: screen.width * screen.height,
      selected: file.id === selectedId,
    });
  }

  candidates.sort((a, b) => {
    if (a.selected !== b.selected) return a.selected ? -1 : 1;
    return b.area - a.area;
  });

  return candidates.slice(0, maxSurfaces).map((candidate) => candidate.tile);
}

export interface ReadingRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Reading card geometry. In normal mode it fills the selected file tile
 * (2 px inset) and is clipped to the visible workspace; expanded mode fills
 * the workspace with a small margin.
 */
export function readingRectForSize(
  tile: ScreenBox,
  viewport: { readonly width: number; readonly height: number },
  size: { readonly width: number; readonly height: number },
): ReadingRect {
  const width = clamp(size.width, 280, Math.max(280, viewport.width));
  const height = clamp(size.height, 200, Math.max(200, viewport.height));
  const x = clamp(
    tile.x + (tile.width - width) / 2,
    0,
    Math.max(0, viewport.width - width),
  );
  const y = clamp(
    tile.y + (tile.height - height) / 2,
    0,
    Math.max(0, viewport.height - height),
  );
  return { x, y, width, height };
}

export function readingRectForTile(
  tile: ScreenBox,
  viewport: { readonly width: number; readonly height: number },
  expanded: boolean,
): ReadingRect {
  const margin = expanded ? 8 : 2;
  const area = expanded
    ? { x: 0, y: 0, width: viewport.width, height: viewport.height }
    : {
        x: Math.max(0, tile.x),
        y: Math.max(0, tile.y),
        width: Math.max(
          0,
          Math.min(tile.x + tile.width, viewport.width) - Math.max(0, tile.x),
        ),
        height: Math.max(
          0,
          Math.min(tile.y + tile.height, viewport.height) - Math.max(0, tile.y),
        ),
      };
  const maxWidth = Math.max(240, area.width - margin * 2);
  const maxHeight = Math.max(160, area.height - margin * 2);
  const width = Math.min(Math.max(280, area.width - margin * 2), maxWidth);
  const height = Math.min(Math.max(200, area.height - margin * 2), maxHeight);
  const x = clamp(
    area.x + (area.width - width) / 2,
    0,
    Math.max(0, viewport.width - width),
  );
  const y = clamp(
    area.y + (area.height - height) / 2,
    0,
    Math.max(0, viewport.height - height),
  );
  return { x, y, width, height };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}