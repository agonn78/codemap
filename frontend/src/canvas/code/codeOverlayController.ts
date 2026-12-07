import type { CodeMapDataset, FileNode, MapSelection } from "../../types";
import type { MapEngine, MapFrame } from "../engine/MapEngine";
import { planCodeSurface, selectCodeTiles, type CodeSurfacePlan, type CodeTile } from "./codeLod";
import { highlightCodeToHtml, sliceLines } from "./highlight";
import { languageObject } from "./languages";
import { PreviewCache, type PreviewEntry } from "./previewCache";
import { ReadingSurface } from "./readingSurface";
import { fetchBatchContent, fetchFileContent } from "../../services/api";
import { demoCodeFor } from "../../features/demo/demoCode";
import { fileKindCss } from "../renderer/theme";
import styles from "../../components/CodeOverlay.module.css";

const css = (name: string): string =>
  (styles as Record<string, string | undefined>)[name] ?? "";

const MAX_SURFACES = 36;
const PREVIEW_LINES = 48;
const BATCH_SIZE = 24;
const RETRY_MS = 6_000;
const CHUNK_BYTES = 256 * 1024;
const MAX_READ_BYTES = 4 * 1024 * 1024;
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
  private reading: ReadingSurface | null = null;
  private readingNode: FileNode | null = null;
  private readingToken = 0;
  private nextOffset: number | null = null;
  private loadingMore = false;
  private loadedBytes = 0;
  private lastFrame: MapFrame | null = null;
  private timer: number | null = null;
  private disposed = false;
  private stamp = 0;
  private selectedId: string | null;
  private activatedId: string | null;
  private dismissedId: string | null = null;
  private pendingReveal: number | null = null;
  private insetRight = 0;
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
    if (event.key === "Escape" && this.reading) {
      event.preventDefault();
      this.closeReading(true);
    }
  };

  constructor(private readonly options: CodeOverlayOptions) {
    this.demo = options.dataset.source === "demo";
    this.dataset = options.dataset;
    this.selectedId = options.selectedId;
    this.activatedId = options.activatedId;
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
    if (this.readingNode && !dataset.byId.has(this.readingNode.id)) {
      this.closeReading(false);
    }
    this.refresh();
  }

  setSelected(id: string | null): void {
    if (this.selectedId === id) return;
    this.selectedId = id;
    if (id === null || (this.dismissedId && this.dismissedId !== id)) {
      this.dismissedId = null;
    }
    this.refresh();
  }

  /** Width covered by an overlaying side panel at narrow viewports. */
  setInsetRight(value: number): void {
    const next = Math.max(0, Math.round(value));
    if (next === this.insetRight) return;
    this.insetRight = next;
    this.refresh();
  }

  setActivated(id: string | null): void {
    this.activatedId = id;
    if (id) this.dismissedId = null;
    this.refresh();
  }

  revealLine(line: number): void {
    this.pendingReveal = line;
    if (this.reading) {
      this.reading.revealLine(line);
      this.pendingReveal = null;
    }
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
    this.reading?.destroy();
    this.reading = null;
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
      reading: this.reading?.currentFileId ?? null,
    };
  }

  private applyFrame(frame: MapFrame): void {
    const selectStarted = performance.now();
    const camera = frame.camera;
    const expandedId =
      this.activatedId && this.activatedId === this.selectedId ? this.activatedId : null;
    const cap = frame.files.length > 40 ? 18 : MAX_SURFACES;
    let tiles = selectCodeTiles(frame.files, camera, {
      selectedId: this.selectedId,
      expandedId,
      maxSurfaces: cap + 1,
    });

    if (this.dismissedId) {
      const dismissed = this.dismissedId;
      tiles = tiles.flatMap((tile) => {
        if (tile.id !== dismissed) return [tile];
        const plan = planCodeSurface(tile.width, tile.height, { selected: false });
        return plan ? [{ ...tile, plan }] : [];
      });
    }

    const readingIndex = tiles.findIndex((tile) => tile.plan.interactive);
    const readingTile = readingIndex >= 0 ? tiles[readingIndex] ?? null : null;
    const staticTiles = readingIndex >= 0 ? tiles.filter((_, index) => index !== readingIndex) : tiles;

    this.selectMs = performance.now() - selectStarted;
    const staticStarted = performance.now();
    this.renderBudget = 3;
    this.needsFill = false;
    this.renderStatic(staticTiles.slice(0, cap));
    this.staticMs = performance.now() - staticStarted;
    this.renderReading(readingTile);
    if (this.needsFill && !this.fillScheduled) {
      this.fillScheduled = true;
      this.fillFrame = requestAnimationFrame(() => {
        this.fillScheduled = false;
        this.fillFrame = null;
        this.refresh();
      });
    }
  }

  private renderReading(tile: CodeTile | null): void {
    if (!tile) {
      const keepOpen =
        this.reading &&
        this.readingNode &&
        this.selectedId === this.readingNode.id &&
        this.reading.element.style.display !== "none";
      if (keepOpen) return;
      if (this.reading) this.closeReading(false);
      return;
    }
    const node = this.nodeFor(tile.id);
    if (!node) {
      this.closeReading(false);
      return;
    }
    const reading = this.ensureReading();
    reading.element.style.display = "flex";
    this.positionReading(tile);
    if (reading.currentFileId !== node.id) this.openReading(node);
    this.options.onReadingChange?.(true);
    if (this.pendingReveal) {
      reading.revealLine(this.pendingReveal);
      this.pendingReveal = null;
    }
  }

  private ensureReading(): ReadingSurface {
    if (this.reading) return this.reading;
    const reading = new ReadingSurface(
      () => this.closeReading(true),
      () => this.refresh(),
    );
    reading.setLoadMoreHandler(() => void this.loadMore());
    this.options.root.append(reading.element);
    this.reading = reading;
    return reading;
  }

  private openReading(node: FileNode): void {
    const reading = this.ensureReading();
    this.readingNode = node;
    this.loadedBytes = 0;
    if (this.demo) {
      reading.setDocument(node, demoCodeFor(node));
      this.nextOffset = null;
      this.updateStatus(false);
      reading.focus();
      return;
    }
    this.nextOffset = null;
    this.loadingMore = false;
    this.loadedBytes = 0;
    reading.setLoading(node);
    reading.focus();
    const token = ++this.readingToken;
    const cached = this.cache.get(node.id);
    if (cached && cached.content && !cached.binary && !cached.error) {
      // The preview already contains the first lines; render immediately and
      // fetch the full chunk in the background to avoid an empty surface.
      reading.setDocument(node, cached.content);
      reading.setStatus("Chargement de la suite…", false);
    }
    fetchFileContent(node.id, 0, CHUNK_BYTES)
      .then((response) => {
        if (this.disposed || token !== this.readingToken) return;
        if (response.binary) {
          reading.setMessage(response.message ?? "Fichier binaire : contenu non affiché.");
          return;
        }
        reading.setDocument(node, response.content);
        this.loadedBytes = response.content.length;
        this.nextOffset = response.nextOffset ?? null;
        if (this.loadedBytes >= MAX_READ_BYTES) this.nextOffset = null;
        this.updateStatus(response.truncated && this.loadedBytes < MAX_READ_BYTES);
      })
      .catch((error: unknown) => {
        if (this.disposed || token !== this.readingToken) return;
        reading.setMessage(error instanceof Error ? error.message : "Lecture impossible.");
      });
  }

  private loadMore(): void {
    const node = this.readingNode;
    const reading = this.reading;
    if (!node || !reading || this.nextOffset === null || this.loadingMore) return;
    if (this.loadedBytes >= MAX_READ_BYTES) {
      this.nextOffset = null;
      this.updateStatus(false);
      return;
    }
    const offset = this.nextOffset;
    this.loadingMore = true;
    reading.setLoadingMore(true);
    const token = this.readingToken;
    fetchFileContent(node.id, offset, CHUNK_BYTES)
      .then((response) => {
        if (this.disposed || token !== this.readingToken) return;
        if (!response.binary && response.content) {
          reading.append(response.content);
          this.loadedBytes += response.content.length;
        }
        this.nextOffset = response.nextOffset ?? null;
        if (this.loadedBytes >= MAX_READ_BYTES) this.nextOffset = null;
        this.loadingMore = false;
        this.updateStatus(response.truncated && this.loadedBytes < MAX_READ_BYTES);
      })
      .catch(() => {
        if (this.disposed || token !== this.readingToken) return;
        this.loadingMore = false;
        reading.setStatus("Chargement interrompu.", true);
      });
  }

  private updateStatus(truncated: boolean): void {
    const reading = this.reading;
    if (!reading) return;
    const lines = reading.lineCount();
    const suffix = truncated
      ? " · aperçu partiel"
      : this.demo
        ? " · démonstration"
        : " · fichier complet";
    reading.setStatus(lines.toLocaleString("fr-FR") + " lignes" + suffix, truncated);
  }

  private positionReading(tile: CodeTile): void {
    const reading = this.reading;
    if (!reading) return;
    const vw = this.options.root.clientWidth || 1;
    const vh = this.options.root.clientHeight || 1;
    const usableW = Math.max(240, vw - this.insetRight);
    const topInset = 48;
    const bottomInset = vh > 520 ? 74 : 18;
    const ratio = reading.isExpanded ? 0.96 : 0.82;
    const margin = reading.isExpanded ? 8 : 12;
    const maxW = Math.max(280, Math.min(usableW - margin * 2, Math.round(usableW * ratio)));
    const maxH = Math.max(
      180,
      Math.min(vh - topInset - bottomInset, Math.round((vh - topInset - bottomInset) * ratio)),
    );
    const width = clamp(Math.max(tile.width, 560), 280, maxW);
    const height = clamp(Math.max(tile.height, 380), 200, maxH);
    const x = clamp(
      tile.x + tile.width / 2 - width / 2,
      margin,
      Math.max(margin, usableW - width - margin),
    );
    const y = clamp(
      tile.y + tile.height / 2 - height / 2,
      topInset,
      Math.max(topInset, vh - bottomInset - height),
    );
    reading.element.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    reading.element.style.width = width + "px";
    reading.element.style.height = height + "px";
  }

  private closeReading(notify: boolean): void {
    this.readingToken++;
    if (notify) this.dismissedId = this.selectedId;
    if (this.reading && this.reading.element.style.display !== "none") {
      this.reading.element.style.display = "none";
      this.options.onReadingChange?.(false);
    }
    // Free the document and the EditorView when the reading card is closed.
    this.reading?.release();
    this.readingNode = null;
    this.nextOffset = null;
    if (notify) this.options.onCloseReading();
  }

  private renderStatic(tiles: readonly CodeTile[]): void {
    this.ensureSurfaceCount(tiles.length);
    const assignment = new Map<Surface, CodeTile>();
    const used = new Set<Surface>();
    for (const tile of tiles) {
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function selectionId(selection: MapSelection | null): string | null {
  return selection && selection.kind === "file" ? selection.id : null;
}