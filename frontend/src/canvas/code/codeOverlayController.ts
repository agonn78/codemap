import type { CodeMapDataset, FileNode, MapSelection } from "../../types";
import type { MapEngine, MapFrame } from "../engine/MapEngine";
import { selectCodeTiles, type CodeSurfacePlan, type CodeTile } from "./codeLod";
import { highlightCodeToHtml, sliceLines } from "./highlight";
import { languageObject } from "./languages";
import { PreviewCache, type PreviewEntry } from "./previewCache";
import { ReadingWindowManager, type ReadingWindowSummary } from "./readingWindowManager";
import { fetchBatchContent } from "../../services/api";
import { demoCodeFor } from "../../features/demo/demoCode";
import { fileKindCss } from "../renderer/theme";
import styles from "../../components/CodeOverlay.module.css";

const css = (name: string): string =>
  (styles as Record<string, string | undefined>)[name] ?? "";

const MAX_SURFACES = 36;
const PREVIEW_LINES = 48;
const BATCH_SIZE = 24;
const RETRY_MS = 6_000;
const HIGHLIGHT_CACHE = 200;

interface Surface {
  readonly el: HTMLDivElement;
  readonly nameEl: HTMLSpanElement;
  readonly metaEl: HTMLSpanElement;
  readonly gutterEl: HTMLDivElement;
  readonly codeEl: HTMLPreElement;
  fileId: string;
  renderedKey: string;
  gutterCount: number;
  planKey: string;
  mode: string;
  selected: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export interface CodeOverlayOptions {
  readonly root: HTMLElement;
  readonly engine: MapEngine;
  readonly dataset: CodeMapDataset;
  readonly selectedId: string | null;
  readonly activatedId: string | null;
  readonly onCloseReading: () => void;
  readonly onReadingChange?: (open: boolean) => void;
  readonly readingScrimOpacity?: number;
  readonly onWindowsChange?: (windows: readonly ReadingWindowSummary[]) => void;
  readonly multiWindow?: boolean;
  readonly onCompare?: (fileId: string) => void;
}

/**
 * Imperative DOM layer above PixiJS. It lays out a bounded pool of code
 * surfaces and one CodeMirror reading card, synchronised with the camera on
 * every rendered frame. No React state is involved in the animation path.
 */
export class CodeOverlayController {
  private readonly surfaces: Surface[] = [];
  private readonly cache = new PreviewCache(240);
  private readonly highlights = new Map<string, { key: string; html: string }>();
  private readonly pending = new Set<string>();
  private readonly failedAt = new Map<string, number>();
  private readonly disposers: (() => void)[] = [];
  private readonly demo: boolean;
  private dataset: CodeMapDataset;
  private readonly windows: ReadingWindowManager;
  private lastFrame: MapFrame | null = null;
  private timer: number | null = null;
  private disposed = false;
  private stamp = 0;
  private selectedId: string | null;
  private cachedTiles: readonly CodeTile[] = [];
  private readonly tileCamera = {
    x: Number.NaN,
    y: Number.NaN,
    zoom: Number.NaN,
    width: 0,
    height: 0,
  };
  private lastTileScanAt = 0;
  private tileScanDirty = true;
  private updates = 0;
  private lastUpdateMs = 0;
  private fetchBatches = 0;
  private fetchBytes = 0;
  private selectMs = 0;
  private staticMs = 0;
  private renderBudget = 8;
  private needsFill = false;
  private fillScheduled = false;
  private fillFrame: number | null = null;
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      this.windows.closeActiveWindow();
    }
  };

  constructor(private readonly options: CodeOverlayOptions) {
    this.demo = options.dataset.source === "demo";
    this.dataset = options.dataset;
    this.selectedId = options.selectedId;
    this.windows = new ReadingWindowManager({
      root: options.root,
      dataset: options.dataset,
      onWindowsChange: options.onWindowsChange ?? (() => {}),
      onCloseReading: options.onCloseReading,
      readingScrimOpacity: options.readingScrimOpacity,
      multiWindow: options.multiWindow,
      onCompare: options.onCompare,
    });
  }

  start(): void {
    this.disposers.push(this.options.engine.onFrame((frame) => this.update(frame)));
    document.addEventListener("keydown", this.onKeyDown);
  }

  /** Updates node metadata after a refresh without dropping the reading view. */
  setDataset(dataset: CodeMapDataset): void {
    if (this.dataset === dataset) return;
    this.dataset = dataset;
    this.cache.clear();
    this.highlights.clear();
    this.failedAt.clear();
    this.tileScanDirty = true;
    this.windows.setDataset(dataset);
    this.refresh();
  }

  setSelected(id: string | null): void {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.tileScanDirty = true;
    this.windows.setSelected(id);
    this.refresh();
  }

  /** Width covered by an overlaying side panel at narrow viewports. */
  setInsetRight(_value: number): void {
    // Reading windows use the map workspace directly; no horizontal inset.
  }

  setActivated(id: string | null): void {
    this.windows.setActivated(id);
  }

  /** Ephemeral reading window opened by zoom auto-focus. */
  setAutoFocus(id: string | null): void {
    this.windows.setAutoActivated(id);
  }

  revealLine(line: number): void {
    if (this.selectedId) this.windows.revealLine(this.selectedId, line);
  }

  destroy(): void {
    this.disposed = true;
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
    document.removeEventListener("keydown", this.onKeyDown);
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.fillFrame !== null) {
      cancelAnimationFrame(this.fillFrame);
      this.fillFrame = null;
    }
    this.windows.destroy();
    for (const surface of this.surfaces) surface.el.remove();
    this.surfaces.length = 0;
    this.cache.clear();
    this.highlights.clear();
    this.options.root.replaceChildren();
  }

  private refresh(): void {
    if (this.lastFrame) this.update(this.lastFrame);
  }

  private update(frame: MapFrame): void {
    this.lastFrame = frame;
    if (this.disposed) return;
    const started = performance.now();
    this.updates++;
    try {
      this.applyFrame(frame);
    } finally {
      this.lastUpdateMs = performance.now() - started;
    }
  }

  /** Lightweight diagnostics for the performance harness. */
  getStats(): {
    updates: number;
    lastUpdateMs: number;
    surfaces: number;
    visibleSurfaces: number;
    previews: number;
    pending: number;
    fetchBatches: number;
    fetchBytes: number;
    selectMs: number;
    staticMs: number;
    reading: string | null;
    readingWindows: number;
    readingViews: number;
  } {
    return {
      updates: this.updates,
      lastUpdateMs: this.lastUpdateMs,
      surfaces: this.surfaces.length,
      visibleSurfaces: this.surfaces.filter((surface) => surface.visible).length,
      previews: this.cache.size,
      pending: this.pending.size,
      fetchBatches: this.fetchBatches,
      fetchBytes: this.fetchBytes,
      selectMs: this.selectMs,
      staticMs: this.staticMs,
      reading: this.windows.activeFileId,
      readingWindows: this.windows.windowCount,
      readingViews: this.windows.mountedViewCount,
    };
  }

  private applyFrame(frame: MapFrame): void {
    const selectStarted = performance.now();
    const cap = frame.files.length > 40 ? 18 : MAX_SURFACES;
    const tiles = this.tilesForFrame(frame, cap);

    this.selectMs = performance.now() - selectStarted;
    const staticStarted = performance.now();
    this.renderBudget = 3;
    this.needsFill = false;
    this.renderStatic(tiles, cap);
    this.staticMs = performance.now() - staticStarted;
    if (this.needsFill && !this.fillScheduled) {
      this.fillScheduled = true;
      this.fillFrame = requestAnimationFrame(() => {
        this.fillScheduled = false;
        this.fillFrame = null;
        this.refresh();
      });
    }
  }

  setReadingScrim(value: number): void {
    this.windows.setReadingScrim(value);
  }

  setMultiWindow(value: boolean): void {
    this.windows.setMultiWindow(value);
  }

  focusWindow(id: string): void {
    this.windows.focusWindow(id);
  }

  minimizeWindow(id: string): void {
    this.windows.minimizeWindow(id);
  }

  restoreWindow(id: string): void {
    this.windows.restoreWindow(id);
  }

  closeWindow(id: string): void {
    this.windows.closeWindow(id);
  }

  tileWindows(): void {
    this.windows.tileWindows();
  }

  resetWindowLayout(): void {
    this.windows.resetLayout();
  }

  /**
   * A pan does not change which tiles are readable, only where they are. The
   * selection/sort pass therefore runs at <= 8 Hz and the cached tiles are
   * translated between scans. This removes thousands of allocations per second
   * while keeping the DOM surfaces glued to the camera.
   */
  private tilesForFrame(frame: MapFrame, cap: number): readonly CodeTile[] {
    const camera = frame.camera;
    const now = performance.now();
    const zoom = camera.zoom;
    const zoomChanged =
      !Number.isFinite(this.tileCamera.zoom) || Math.abs(zoom - this.tileCamera.zoom) > zoom * 0.0005;
    const resized =
      this.tileCamera.width !== camera.viewportWidth ||
      this.tileCamera.height !== camera.viewportHeight;
    const moved =
      (Math.abs(camera.x - this.tileCamera.x) + Math.abs(camera.y - this.tileCamera.y)) * zoom;

    if (
      this.tileScanDirty ||
      zoomChanged ||
      resized ||
      now - this.lastTileScanAt >= 120 ||
      moved >= 140
    ) {
      this.cachedTiles = selectCodeTiles(frame.files, camera, {
        selectedId: this.selectedId,
        maxSurfaces: cap + 1,
      });
      this.tileCamera.x = camera.x;
      this.tileCamera.y = camera.y;
      this.tileCamera.zoom = zoom;
      this.tileCamera.width = camera.viewportWidth;
      this.tileCamera.height = camera.viewportHeight;
      this.lastTileScanAt = now;
      this.tileScanDirty = false;
      return this.cachedTiles;
    }

    const dx = (this.tileCamera.x - camera.x) * zoom;
    const dy = (this.tileCamera.y - camera.y) * zoom;
    if (dx !== 0 || dy !== 0) {
      for (const tile of this.cachedTiles) {
        const mutable = tile as { x: number; y: number };
        mutable.x += dx;
        mutable.y += dy;
      }
      this.tileCamera.x = camera.x;
      this.tileCamera.y = camera.y;
    }
    return this.cachedTiles;
  }

  private renderStatic(tiles: readonly CodeTile[], limit = tiles.length): void {
    const visibleCount = Math.min(limit, tiles.length);
    this.ensureSurfaceCount(visibleCount);
    const assignment = new Map<Surface, CodeTile>();
    const used = new Set<Surface>();
    for (let index = 0; index < visibleCount; index += 1) {
      const tile = tiles[index];
      if (!tile) continue;
      let surface = this.surfaces.find(
        (candidate) => !used.has(candidate) && candidate.fileId === tile.id,
      );
      if (!surface) surface = this.surfaces.find((candidate) => !used.has(candidate));
      if (!surface) break;
      used.add(surface);
      assignment.set(surface, tile);
    }
    for (let index = 0; index < this.surfaces.length; index++) {
      const surface = this.surfaces[index];
      if (!surface) continue;
      const tile = assignment.get(surface);
      if (!tile) {
        if (surface.visible) {
          surface.el.style.display = "none";
          surface.visible = false;
          surface.fileId = "";
        }
        continue;
      }
      const node = this.nodeFor(tile.id);
      if (!node || node.type !== "file") {
        surface.el.style.display = "none";
        surface.visible = false;
        continue;
      }
      if (!surface.visible) {
        surface.visible = true;
        surface.el.style.display = "flex";
      }
      if (surface.mode !== tile.plan.mode) {
        surface.mode = tile.plan.mode;
        surface.el.dataset.mode = tile.plan.mode;
      }
      const selected = tile.id === this.selectedId;
      if (surface.selected !== selected) {
        surface.selected = selected;
        surface.el.dataset.selected = selected ? "true" : "false";
        surface.el.style.zIndex = selected ? "2" : "1";
      }
      const x = Math.round(tile.x * 2) / 2;
      const y = Math.round(tile.y * 2) / 2;
      const width = Math.max(1, Math.round(tile.width * 2) / 2);
      const height = Math.max(1, Math.round(tile.height * 2) / 2);
      if (surface.x !== x || surface.y !== y) {
        surface.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        surface.x = x;
        surface.y = y;
      }
      if (surface.width !== width) {
        surface.el.style.width = width + "px";
        surface.width = width;
      }
      if (surface.height !== height) {
        surface.el.style.height = height + "px";
        surface.height = height;
      }
      this.renderSurface(surface, node, tile.plan, height);
    }
  }

  private renderSurface(
    surface: Surface,
    node: FileNode,
    plan: CodeSurfacePlan,
    height: number,
  ): void {
    const planKey =
      plan.mode +
      "|" +
      plan.fontSize +
      "|" +
      plan.lineNumbers +
      "|" +
      plan.headerHeight +
      "|" +
      (plan.compact === true ? "compact" : "normal");
    const planChanged = surface.planKey !== planKey;
    if (planChanged) {
      surface.planKey = planKey;
      surface.el.style.setProperty("--code-font", plan.fontSize + "px");
      surface.el.style.setProperty("--code-line", plan.lineHeight + "px");
      surface.el.style.setProperty("--head-height", plan.headerHeight + "px");
      surface.el.dataset.compact = plan.compact === true ? "true" : "false";
    }
    if (surface.fileId !== node.id) {
      surface.fileId = node.id;
      surface.renderedKey = "";
      surface.gutterCount = -1;
      surface.nameEl.textContent = node.name;
      surface.nameEl.title = node.path;
      surface.metaEl.textContent = node.language || "";
      surface.el.dataset.fileId = node.id;
      surface.el.style.setProperty("--kind-color", fileKindCss(node.kind));
    }

    let preview = this.cache.get(node.id);
    if (!preview && this.demo && this.renderBudget <= 0) {
      if (surface.renderedKey !== "deferred") {
        surface.codeEl.textContent = "";
        surface.gutterEl.textContent = "";
        surface.renderedKey = "deferred";
      }
      this.needsFill = true;
      return;
    }
    if (!preview && this.demo) {
      this.renderBudget--;
      const content = demoCodeFor(node);
      preview = {
        content,
        language: node.language ?? "",
        binary: false,
        truncated: false,
        error: null,
        fetchedAt: ++this.stamp,
        lineCount: content.length === 0 ? 0 : content.split("\n").length,
      };
      this.cache.set(node.id, preview);
    }
    if (!preview) {
      if (surface.renderedKey !== "pending") {
        surface.codeEl.textContent = "…";
        surface.renderedKey = "pending";
        surface.gutterEl.textContent = "";
        surface.gutterCount = 0;
      }
      this.queuePreview(node.id);
      return;
    }
    if (preview.binary || preview.error) {
      if (surface.renderedKey !== "binary") {
        surface.codeEl.textContent = preview.binary
          ? "Fichier binaire"
          : "Contenu indisponible";
        surface.renderedKey = "binary";
        surface.gutterEl.textContent = "";
        surface.gutterCount = 0;
      }
      return;
    }
    const lineCount = Math.min(preview.lineCount, PREVIEW_LINES);
    const rows = Math.max(
      0,
      Math.min(lineCount, Math.floor((height - plan.headerHeight) / plan.lineHeight)),
    );
    const needed = Math.min(PREVIEW_LINES, rows + 2);
    const key = node.id + "|" + preview.fetchedAt + "|" + needed;
    if (surface.renderedKey !== key) {
      if (this.renderBudget <= 0) {
        this.needsFill = true;
        if (surface.renderedKey !== "deferred") {
          surface.codeEl.textContent = "";
          surface.gutterEl.textContent = "";
          surface.renderedKey = "deferred";
        }
        return;
      }
      this.renderBudget--;
      surface.codeEl.innerHTML = this.highlight(node, preview, needed);
      surface.renderedKey = key;
    }
    if (surface.gutterCount !== rows) {
      surface.gutterEl.textContent = plan.lineNumbers ? gutter(rows) : "";
      surface.gutterCount = rows;
    }
    if (planChanged) {
      surface.gutterEl.style.display = plan.lineNumbers ? "block" : "none";
    }
  }

  private highlight(node: FileNode, preview: PreviewEntry, lines: number): string {
    const cacheKey = node.id + "|" + lines;
    const key = node.id + "|" + preview.fetchedAt + "|" + (node.language ?? "") + "|" + lines;
    const cached = this.highlights.get(cacheKey);
    if (cached && cached.key === key) return cached.html;
    const html = highlightCodeToHtml(sliceLines(preview.content, lines), languageObject(node));
    this.highlights.set(cacheKey, { key, html });
    if (this.highlights.size > HIGHLIGHT_CACHE) {
      const oldest = this.highlights.keys().next();
      if (!oldest.done) this.highlights.delete(oldest.value);
    }
    return html;
  }

  private ensureSurfaceCount(count: number): void {
    while (this.surfaces.length < Math.min(count, MAX_SURFACES)) {
      this.surfaces.push(this.createSurface());
    }
  }

  private createSurface(): Surface {
    const el = document.createElement("div");
    el.className = css("surface");
    el.dataset.mode = "snippet";
    const header = document.createElement("div");
    header.className = css("header");
    const dot = document.createElement("span");
    dot.className = css("dot");
    const nameEl = document.createElement("span");
    nameEl.className = css("name");
    const metaEl = document.createElement("span");
    metaEl.className = css("meta");
    header.append(dot, nameEl, metaEl);
    const body = document.createElement("div");
    body.className = css("body");
    const gutterEl = document.createElement("div");
    gutterEl.className = css("gutter");
    el.setAttribute("aria-hidden", "true");
    el.setAttribute("aria-hidden", "true");
    const codeEl = document.createElement("pre");
    codeEl.className = css("code");
    codeEl.setAttribute("translate", "no");
    body.append(gutterEl, codeEl);
    el.append(header, body);
    this.options.root.append(el);
    return {
      el,
      nameEl,
      metaEl,
      gutterEl,
      codeEl,
      fileId: "",
      renderedKey: "",
      gutterCount: -1,
      planKey: "",
      mode: "",
      selected: false,
      x: Number.NaN,
      y: Number.NaN,
      width: Number.NaN,
      height: Number.NaN,
      visible: false,
    };
  }

  private nodeFor(id: string): FileNode | null {
    const node = this.dataset.byId.get(id);
    return node && node.type === "file" ? node : null;
  }

  private queuePreview(id: string): void {
    if (this.cache.get(id) || this.pending.has(id)) return;
    const failed = this.failedAt.get(id);
    if (failed !== undefined && performance.now() - failed < RETRY_MS) return;
    if (this.failedAt.size > 2048) {
      const oldest = this.failedAt.keys().next();
      if (!oldest.done) this.failedAt.delete(oldest.value);
    }
    this.pending.add(id);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.timer !== null) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, 60);
  }

  private async flush(): Promise<void> {
    if (this.disposed || this.pending.size === 0) return;
    const ids: string[] = [];
    for (const id of this.pending) {
      ids.push(id);
      if (ids.length >= BATCH_SIZE) break;
    }
    for (const id of ids) this.pending.delete(id);
    try {
      const response = await fetchBatchContent(ids, PREVIEW_LINES);
      if (this.disposed) return;
      this.fetchBatches++;
      for (const item of response.items) this.fetchBytes += item.content.length;
      for (const item of response.items) {
        if (item.error) {
          this.failedAt.set(item.id, performance.now());
          continue;
        }
        this.cache.set(item.id, {
          content: item.content,
          language: item.language ?? "",
          binary: item.binary,
          truncated: item.truncated,
          error: null,
          fetchedAt: ++this.stamp,
          lineCount: item.lines,
        });
      }
    } catch {
      for (const id of ids) this.failedAt.set(id, performance.now());
    }
    if (this.pending.size > 0) this.scheduleFlush();
    this.refresh();
  }
}

function gutter(rows: number): string {
  if (rows <= 0) return "";
  let text = "1";
  for (let line = 2; line <= rows; line++) text += "\n" + line;
  return text;
}


export function selectionId(selection: MapSelection | null): string | null {
  return selection && selection.kind === "file" ? selection.id : null;
}
