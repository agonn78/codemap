import { Application, Container, Graphics } from "pixi.js";
import type { Camera } from "../camera/Camera";
import type {
  CodeMapDataset,
  FileNode,
  FolderNode,
  GitFileStatus,
  LodProfile,
  MapColorMode,
  Rect,
  ResolvedTheme,
} from "../../types";
import type { FileBox, FolderBox, LayoutBox, LayoutResult } from "../../types/layout";
import { formatBytes, plural } from "../../utils/format";
import { fitLabel } from "./labelMetrics";
import { InstancedFiles } from "./InstancedFiles";
import { LabelGrid } from "./LabelGrid";
import { LabelPool } from "./LabelPool";
import { GridLayer } from "./GridLayer";
import {
  DARK_CANVAS_PALETTE,
  FILE_COLORS,
  canvasPalette,
  fileColor,
  folderAccent,
  folderColor,
  worstGitStatus,
  type CanvasPalette,
} from "./theme";

export interface RendererUpdateResult {
  readonly chunksVisible: number;
  /** Screen-space folder/grid pass, in milliseconds. */
  readonly screenMs: number;
  /** Label collision and placement pass, in milliseconds. */
  readonly labelsMs: number;
  /** Selection, hover and pulse overlay pass, in milliseconds. */
  readonly overlayMs: number;
}

interface FilePulse {
  readonly id: string;
  readonly color: number;
  readonly start: number;
  readonly duration: number;
}

interface ScreenState {
  x: number;
  y: number;
  zoom: number;
  width: number;
  height: number;
  level: string;
  folderDepth: number;
  folders: number;
  revision: number;
}

interface LabelState extends ScreenState {
  files: number;
}

interface RenderChunk {
  readonly key: string;
  readonly container: Container;
  readonly graphics: Graphics;
  readonly files: readonly FileBox[];
  readonly bounds: Rect;
  readonly fileCount: number;
}

const CHUNK_SIZE = 1500;
// Text textures only need the display density; 2x on a 1x screen doubles the
// texture memory and fill cost for no visible benefit.
const TEXT_RESOLUTION =
  typeof window === "undefined" ? 2 : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
// Screen-space labels are translated with the camera during a pan. Their
// collision/content pass only runs once the map settles, and at most 5 Hz
// while zooming: text rasterisation is the expensive part of navigation.
const LABEL_SETTLE_MS = 180;
const LABEL_ZOOM_MS = 200;

export class MapRenderer {
  private readonly world = new Container();
  private readonly folderLayer = new Container();
  private readonly fileLayer = new Container();
  private readonly folderDepthLayers = new Map<number, Container>();
  private readonly labelLayer = new Container();
  private readonly overlay = new Graphics();
  private readonly folderScreen = new Graphics();
  private readonly grid = new GridLayer();

  private theme: ResolvedTheme = "dark";
  private palette: CanvasPalette = DARK_CANVAS_PALETTE;
  private themeObserver: MutationObserver | null = null;

  private readonly folderLabels: LabelPool;
  private readonly folderMeta: LabelPool;
  private readonly fileLabels: LabelPool;
  private readonly fileMeta: LabelPool;
  private readonly instanced: boolean;
  private readonly instancedFiles: InstancedFiles | null;

  private chunks: RenderChunk[] = [];
  private readonly chunkByKey = new Map<string, RenderChunk>();
  private boxes: ReadonlyMap<string, LayoutBox> = new Map();
  private folderBoxes: readonly FolderBox[] = [];
  private readonly folderColors = new Map<string, number>();
  private dataset: CodeMapDataset | null = null;
  private selectionId: string | null = null;
  private hoverId: string | null = null;
  private colorMode: MapColorMode = "language";
  private gitStatuses: ReadonlyMap<string, GitFileStatus> = new Map();
  private readonly labelGrid = new LabelGrid();
  private readonly dirtyChunks = new Set<string>();
  private pulses: FilePulse[] = [];
  private readonly folderMetaCache = new Map<
    string,
    { files: number; bytes: number; value: string }
  >();
  private readonly fileMetaCache = new Map<
    string,
    { extension: string; size: number; value: string }
  >();
  private readonly labelFitCache = new Map<string, Map<string, Map<number, string>>>();
  private labelFitCount = 0;
  private screenRevision = 0;
  private readonly labelState: LabelState = {
    x: Number.NaN,
    y: Number.NaN,
    zoom: Number.NaN,
    width: Number.NaN,
    height: Number.NaN,
    level: "",
    folderDepth: 0,
    folders: 0,
    revision: -1,
    files: 0,
  };
  private lastCamera: Camera | null = null;
  private lastProfile: LodProfile | null = null;
  private lastLabelRefreshAt = 0;
  private lastCameraMoveAt = 0;
  private prevCameraX = Number.NaN;
  private prevCameraY = Number.NaN;
  private prevCameraZoom = Number.NaN;
  private outlineState: { zoom: number; level: string; revision: number } | null = null;
  private lastVisibleFolders: readonly FolderBox[] = [];
  private lastVisibleFiles: readonly FileBox[] = [];

  constructor(private readonly app: Application, instanced = false) {
    this.instanced = instanced;
    this.theme = readDocumentTheme();
    this.palette = canvasPalette(this.theme);
    this.grid.setPalette(this.palette);
    // Grid, folder fills, files and folder outlines all live in world space so
    // a pan only changes the world container transform.
    this.world.addChild(this.grid.graphics);
    this.world.addChild(this.folderLayer);
    if (instanced) {
      this.instancedFiles = new InstancedFiles();
      this.world.addChild(this.instancedFiles.layer);
    } else {
      this.instancedFiles = null;
      this.world.addChild(this.fileLayer);
    }
    this.world.addChild(this.folderScreen);
    this.app.stage.addChild(this.world, this.labelLayer, this.overlay);

    this.folderLabels = new LabelPool(
      this.labelLayer,
      { font: "folder", fontSize: 13, fill: this.palette.labelPrimary, fontWeight: "600", stroke: { color: this.palette.labelStroke, width: 3 } },
      TEXT_RESOLUTION,
    );
    this.folderMeta = new LabelPool(
      this.labelLayer,
      { font: "meta", fontSize: 10.5, fill: this.palette.labelSecondary, fontWeight: "400", stroke: { color: this.palette.labelStroke, width: 3 } },
      TEXT_RESOLUTION,
    );
    this.fileLabels = new LabelPool(
      this.labelLayer,
      { font: "file", fontSize: 11.5, fill: this.palette.labelPrimary, fontWeight: "500", stroke: { color: this.palette.labelStroke, width: 3 } },
      TEXT_RESOLUTION,
    );
    this.fileMeta = new LabelPool(
      this.labelLayer,
      { font: "meta", fontSize: 10.5, fill: this.palette.labelSecondary, fontWeight: "400", stroke: { color: this.palette.labelStroke, width: 3 } },
      TEXT_RESOLUTION,
    );

    this.app.renderer.background.color = this.palette.background;
    this.observeTheme();
  }

  get background(): number {
    return this.palette.background;
  }

  getTheme(): ResolvedTheme {
    return this.theme;
  }

  /**
   * Switches the whole PixiJS palette (canvas, grid, labels, folders, selection)
   * without touching the layout, the dataset or the camera.
   */
  setTheme(theme: ResolvedTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.palette = canvasPalette(theme);
    this.app.renderer.background.color = this.palette.background;
    this.grid.setPalette(this.palette);
    this.folderLabels.setPalette(this.palette.labelPrimary, this.palette.labelStroke);
    this.folderMeta.setPalette(this.palette.labelSecondary, this.palette.labelStroke);
    this.fileLabels.setPalette(this.palette.labelPrimary, this.palette.labelStroke);
    this.fileMeta.setPalette(this.palette.labelSecondary, this.palette.labelStroke);

    if (this.dataset) {
      this.clearFolders();
      this.buildFolders(this.folderBoxes);
      if (this.instancedFiles) {
        this.instancedFiles.setColors(
          (id) => this.colorForFile(id),
          this.palette.fileAlpha,
        );
      } else {
        this.repaintAllChunks();
      }
    }
    this.screenRevision += 1;
    // The ticker stops when idle: repaint screen-space layers from the last
    // frame so a theme switch is visible without moving the camera.
    if (this.lastCamera && this.lastProfile) {
      this.grid.draw(this.lastCamera);
      this.drawFolderOutlines(this.lastProfile, this.lastCamera.zoom, true);
      this.updateLabels(
        this.lastCamera,
        this.lastProfile,
        this.lastVisibleFolders,
        this.lastVisibleFiles,
      );
      this.labelLayer.position.set(0, 0);
      this.folderLabels.reproject(this.lastCamera);
      this.folderMeta.reproject(this.lastCamera);
      this.fileLabels.reproject(this.lastCamera);
      this.fileMeta.reproject(this.lastCamera);
      this.lastLabelRefreshAt = performance.now();
      this.drawOverlay(this.lastCamera);
      this.rememberLabels(
        this.lastCamera,
        this.lastProfile,
        this.lastVisibleFolders,
        this.lastVisibleFiles,
      );
    }
    this.app.render();
  }

  private observeTheme(): void {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    this.themeObserver = new MutationObserver(() => this.setTheme(readDocumentTheme()));
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  }

  setLayout(layout: LayoutResult, dataset: CodeMapDataset): void {
    const sameProject =
      this.dataset !== null &&
      this.dataset.projectId === dataset.projectId &&
      this.dataset.rootId === dataset.rootId &&
      this.dataset.source === dataset.source &&
      this.dataset.seed === dataset.seed;

    if (!sameProject) {
      this.clearScene();
      this.dataset = dataset;
      this.boxes = layout.boxes;
      this.folderBoxes = layout.folders;
      this.selectionId = null;
      this.hoverId = null;
      this.buildFolders(layout.folders);
      this.buildFileLayer(layout.files);
      this.pruneTextTextureKeys();
      this.screenRevision += 1;
      return;
    }

    const affectedChunks = this.collectAffectedChunks(layout, dataset);
    this.dataset = dataset;
    this.boxes = layout.boxes;
    this.folderBoxes = layout.folders;
    this.clearFolders();
    this.buildFolders(layout.folders);

    if (this.instancedFiles) {
      if (affectedChunks === null) {
        this.instancedFiles.setFiles(
          layout.files,
          (id) => this.colorForFile(id),
          this.palette.fileAlpha,
        );
      } else if (affectedChunks.size > 0) {
        this.instancedFiles.rebuildChunks(
          affectedChunks,
          layout.files,
          (id) => this.colorForFile(id),
          this.palette.fileAlpha,
        );
      }
      this.pruneTextTextureKeys();
      this.screenRevision += 1;
      return;
    }

    if (affectedChunks === null) {
      this.clearFiles();
      this.buildFileLayer(layout.files);
      this.screenRevision += 1;
      return;
    }
    if (affectedChunks.size > 0) {
      this.rebuildChunks(affectedChunks, layout.files);
    }
    this.pruneTextTextureKeys();
    this.screenRevision += 1;
  }

  private collectAffectedChunks(
    layout: LayoutResult,
    dataset: CodeMapDataset,
  ): Set<string> | null {
    const nextFileIds = new Set<string>();
    const affected = new Set<string>();
    let changedFiles = 0;

    for (const file of layout.files) {
      nextFileIds.add(file.id);
      const previousBox = this.boxes.get(file.id);
      const previous = previousBox?.kind === "file" ? previousBox : undefined;
      const previousKind = this.dataset?.byId.get(file.id);
      const nextKind = dataset.byId.get(file.id);
      const kindChanged =
        previousKind?.type === "file" &&
        nextKind?.type === "file" &&
        previousKind.kind !== nextKind.kind;
      const colorInputChanged =
        previousKind?.type === "file" &&
        nextKind?.type === "file" &&
        ((this.colorMode === "size" && previousKind.size !== nextKind.size) ||
          (this.colorMode === "age" && previousKind.modifiedAt !== nextKind.modifiedAt));
      const moved =
        !previous ||
        previous.x !== file.x ||
        previous.y !== file.y ||
        previous.width !== file.width ||
        previous.height !== file.height;
      if (moved || kindChanged || colorInputChanged) {
        changedFiles += 1;
        if (previous) affected.add(chunkKey(previous));
        affected.add(chunkKey(file));
      }
    }
    for (const [id, previous] of this.boxes) {
      if (previous.kind !== "file" || nextFileIds.has(id)) continue;
      changedFiles += 1;
      affected.add(chunkKey(previous));
    }

    if (changedFiles > Math.max(4_000, layout.files.length * 0.5)) {
      return null;
    }
    return affected;
  }

  private frameCount = 0;

  /**
   * Pixi keeps a key for every distinct label string ever rendered, even after
   * the texture is returned to the pool. Pruning null entries keeps this table
   * bounded during long sessions.
   */
  private pruneTextTextureKeys(): void {
    const system = (this.app.renderer as unknown as {
      canvasText?: { _activeTextures?: Record<string, unknown> };
    }).canvasText;
    const textures = system?._activeTextures;
    if (!textures) return;
    for (const key of Object.keys(textures)) {
      if (textures[key] === null) delete textures[key];
    }
  }

  update(
    camera: Camera,
    profile: LodProfile,
    visibleFolders: readonly FolderBox[],
    visibleFiles: readonly FileBox[],
    zoom: number,
  ): RendererUpdateResult {
    const width = camera.width;
    const height = camera.height;

    this.lastCamera = camera;
    this.lastProfile = profile;
    this.lastVisibleFolders = visibleFolders;
    this.lastVisibleFiles = visibleFiles;

    this.world.position.set(width / 2 - camera.x * zoom, height / 2 - camera.y * zoom);
    this.world.scale.set(zoom);

    const now = performance.now();
    const cameraMoved =
      this.prevCameraX !== camera.x ||
      this.prevCameraY !== camera.y ||
      this.prevCameraZoom !== camera.zoom;
    if (cameraMoved) this.lastCameraMoveAt = now;
    this.prevCameraX = camera.x;
    this.prevCameraY = camera.y;
    this.prevCameraZoom = camera.zoom;
    const settled = now - this.lastCameraMoveAt >= LABEL_SETTLE_MS;

    const screenStarted = performance.now();
    this.grid.draw(camera);
    this.drawFolderOutlines(profile, camera.zoom, settled);
    const screenMs = performance.now() - screenStarted;

    for (const [depth, layer] of this.folderDepthLayers) {
      layer.visible = depth <= profile.folderMaxDepth;
    }

    let chunksVisible = 0;
    if (this.instancedFiles) {
      this.instancedFiles.layer.visible = profile.showFiles;
      if (profile.showFiles) chunksVisible = this.instancedFiles.update(camera);
    } else {
      const viewport = camera.getVisibleWorldRect(80);
      this.fileLayer.visible = profile.showFiles;
      if (profile.showFiles) {
        for (const chunk of this.chunks) {
          const visible =
            chunk.bounds.x < viewport.x + viewport.width &&
            chunk.bounds.x + chunk.bounds.width > viewport.x &&
            chunk.bounds.y < viewport.y + viewport.height &&
            chunk.bounds.y + chunk.bounds.height > viewport.y;
          chunk.container.visible = visible;
          if (visible) {
            chunksVisible += 1;
            if (this.dirtyChunks.has(chunk.key)) {
              this.drawChunkFiles(chunk.graphics, chunk.files);
              this.dirtyChunks.delete(chunk.key);
            }
          }
        }
      } else {
        for (const chunk of this.chunks) chunk.container.visible = false;
      }
    }

    const labelsStarted = performance.now();
    const zoomChanged =
      this.labelState.zoom !== camera.zoom ||
      this.labelState.width !== camera.width ||
      this.labelState.height !== camera.height ||
      this.labelState.level !== profile.level ||
      this.labelState.folderDepth !== profile.folderLabelMaxDepth ||
      this.labelState.revision !== this.screenRevision;
    const labelsDue = zoomChanged
      ? now - this.lastLabelRefreshAt >= LABEL_ZOOM_MS
      : now - this.lastCameraMoveAt >= LABEL_SETTLE_MS &&
        now - this.lastLabelRefreshAt >= LABEL_SETTLE_MS;
    if (labelsDue) {
      // Text rasterisation is the expensive part: it only happens once the
      // map is still, or at most 5 Hz during a zoom. Existing labels stay
      // visible and world-anchored between passes.
      this.updateLabels(camera, profile, visibleFolders, visibleFiles);
      this.rememberLabels(camera, profile, visibleFolders, visibleFiles);
      this.lastLabelRefreshAt = now;
    }
    // Existing labels are reprojected every frame: pan and zoom stay glued
    // without regenerating a single glyph texture.
    this.folderLabels.reproject(camera);
    this.folderMeta.reproject(camera);
    this.fileLabels.reproject(camera);
    this.fileMeta.reproject(camera);
    const labelsMs = performance.now() - labelsStarted;

    const overlayStarted = performance.now();
    this.drawOverlay(camera);
    const overlayMs = performance.now() - overlayStarted;

    this.frameCount += 1;
    if (this.frameCount % 600 === 0) this.pruneTextTextureKeys();
    return { chunksVisible, screenMs, labelsMs, overlayMs };
  }

  getChunkCount(): number {
    return this.instancedFiles?.chunkCount ?? this.chunks.length;
  }

  setSelection(id: string | null): void {
    this.selectionId = id;
  }

  setHover(id: string | null): void {
    this.hoverId = id;
  }

  /**
   * Switches the tile colour mode without recomputing the treemap layout.
   * The dataset, selection and chunk bounds are preserved; only the affected
   * file chunks (and the folder outlines) are repainted.
   *
   * `gitStatuses` is retained when omitted so a mode can be toggled without
   * rebuilding the status map on every call.
   */
  setColorMode(mode: MapColorMode, gitStatuses?: ReadonlyMap<string, GitFileStatus>): void {
    const previousStatuses = this.gitStatuses;
    const nextStatuses = gitStatuses ?? previousStatuses;
    const modeChanged = mode !== this.colorMode;
    const statusesChanged = !sameGitStatuses(previousStatuses, nextStatuses);

    this.colorMode = mode;
    this.gitStatuses = nextStatuses;

    if (!this.dataset) return;
    if (!modeChanged && !(mode === "git" && statusesChanged)) return;

    this.clearFolders();
    this.buildFolders(this.folderBoxes);

    if (this.instancedFiles) {
      this.instancedFiles.setColors(
        (id) => this.colorForFile(id),
        this.palette.fileAlpha,
      );
    } else if (mode === "git" && !modeChanged && statusesChanged) {
      const changedIds = changedGitStatusIds(previousStatuses, nextStatuses);
      this.repaintChunks(changedIds);
    } else {
      this.repaintAllChunks();
    }

    this.screenRevision += 1;
    if (this.lastCamera && this.lastProfile) {
      this.drawFolderOutlines(this.lastProfile, this.lastCamera.zoom, true);
      this.rememberLabels(
        this.lastCamera,
        this.lastProfile,
        this.lastVisibleFolders,
        this.lastVisibleFiles,
      );
    }
    this.app.render();
  }

  getColorMode(): MapColorMode {
    return this.colorMode;
  }

  redrawOverlay(camera: Camera): void {
    this.drawOverlay(camera);
  }

  pulseFile(id: string, color: number, duration = 900): void {
    if (!this.boxes.has(id)) return;
    this.pulses.push({ id, color, start: performance.now(), duration });
  }

  hasPulses(): boolean {
    if (this.pulses.length === 0) return false;
    this.prunePulses(performance.now());
    return this.pulses.length > 0;
  }

  /** In-place compaction: the tick must not allocate while nothing is pulsing. */
  private prunePulses(now: number): void {
    let write = 0;
    for (let read = 0; read < this.pulses.length; read += 1) {
      const pulse = this.pulses[read];
      if (pulse && now - pulse.start < pulse.duration) {
        this.pulses[write] = pulse;
        write += 1;
      }
    }
    this.pulses.length = write;
  }

  destroy(): void {
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.clearScene();
    this.instancedFiles?.destroy();
    if (this.instanced) this.fileLayer.destroy({ children: true });
    this.folderLabels.destroy();
    this.folderMeta.destroy();
    this.fileLabels.destroy();
    this.fileMeta.destroy();
    this.grid.destroy();
    this.folderScreen.destroy();
    this.overlay.destroy();
    this.world.destroy({ children: true });
  }

  private clearScene(): void {
    this.clearFolders();
    this.clearFiles();
    this.folderScreen.clear();
    this.outlineState = null;
    this.labelLayer.position.set(0, 0);
    this.dataset = null;
  }

  private clearFolders(): void {
    for (const container of this.folderDepthLayers.values()) {
      container.removeChildren().forEach((child) => child.destroy({ children: true }));
      container.destroy();
    }
    this.folderDepthLayers.clear();
    this.folderLayer.removeChildren();
    this.folderColors.clear();
  }

  private clearFiles(): void {
    this.fileLayer.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.chunks = [];
    this.chunkByKey.clear();
    this.dirtyChunks.clear();
  }

  private buildFolders(folders: readonly FolderBox[]): void {
    const graphicsByDepth = new Map<number, Graphics>();
    const containerByDepth = new Map<number, Container>();
    const gitStatuses = this.colorMode === "git" ? this.computeFolderGitStatuses() : null;

    for (const folder of folders) {
      if (folder.isRoot || folder.depth === 0) continue;

      let graphics = graphicsByDepth.get(folder.depth);
      if (!graphics) {
        graphics = new Graphics();
        const container = new Container();
        container.addChild(graphics);
        this.folderLayer.addChild(container);
        graphicsByDepth.set(folder.depth, graphics);
        containerByDepth.set(folder.depth, container);
        this.folderDepthLayers.set(folder.depth, container);
      }

      const node = this.dataset?.byId.get(folder.id);
      const accent = folderColor(
        this.colorMode,
        {
          id: folder.id,
          totalBytes: node?.type === "folder" ? node.stats.totalBytes : undefined,
          modifiedAt: node?.type === "folder" ? node.modifiedAt : undefined,
        },
        gitStatuses?.get(folder.id),
      );
      this.folderColors.set(folder.id, accent);
      const depthScale = folder.depth <= 1 ? 1 : folder.depth === 2 ? 0.84 : 0.66;
      graphics.rect(folder.x, folder.y, folder.width, folder.height).fill({
        color: accent,
        alpha: this.palette.folderFillAlpha * depthScale,
      });
      graphics.rect(folder.x, folder.y, folder.width, folder.height).stroke({
        width: 1.5,
        color: accent,
        alpha: this.palette.folderOutlineAlpha * depthScale,
      });
      if (folder.headerHeight > 0) {
        graphics
          .rect(folder.x, folder.y, folder.width, folder.headerHeight)
          .fill({ color: accent, alpha: this.palette.folderHeaderAlpha * depthScale });
        graphics
          .rect(folder.x, folder.y, folder.width, folder.headerHeight)
          .stroke({
            width: 1,
            color: accent,
            alpha: this.palette.folderHeaderOutlineAlpha * depthScale,
          });
      }
    }

    const sortedDepths = [...containerByDepth.keys()].sort((a, b) => a - b);
    for (const depth of sortedDepths) {
      const container = containerByDepth.get(depth);
      if (container) this.folderLayer.addChild(container);
    }
  }

  private buildFileLayer(files: readonly FileBox[]): void {
    if (this.instancedFiles) {
      this.instancedFiles.setFiles(
        files,
        (id) => this.colorForFile(id),
        this.palette.fileAlpha,
      );
    } else {
      this.buildFiles(files);
    }
  }

  private buildFiles(files: readonly FileBox[]): void {
    const buckets = new Map<string, FileBox[]>();
    for (const file of files) {
      const key = chunkKey(file);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(file);
      else buckets.set(key, [file]);
    }
    for (const [key, chunkFiles] of buckets) {
      const chunk = this.createChunk(key, chunkFiles);
      this.chunkByKey.set(key, chunk);
      this.chunks.push(chunk);
    }
  }

  private rebuildChunks(keys: ReadonlySet<string>, files: readonly FileBox[]): void {
    for (const key of keys) {
      const chunk = this.chunkByKey.get(key);
      if (chunk) {
        chunk.container.destroy({ children: true });
        this.chunkByKey.delete(key);
        this.dirtyChunks.delete(key);
      }
    }

    const buckets = new Map<string, FileBox[]>();
    for (const file of files) {
      const key = chunkKey(file);
      if (!keys.has(key)) continue;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(file);
      else buckets.set(key, [file]);
    }
    for (const [key, chunkFiles] of buckets) {
      const chunk = this.createChunk(key, chunkFiles);
      this.chunkByKey.set(key, chunk);
    }
    this.chunks = [...this.chunkByKey.values()];
  }

  private createChunk(key: string, chunkFiles: FileBox[]): RenderChunk {
    const graphics = new Graphics();
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const file of chunkFiles) {
      minX = Math.min(minX, file.x);
      minY = Math.min(minY, file.y);
      maxX = Math.max(maxX, file.x + file.width);
      maxY = Math.max(maxY, file.y + file.height);
    }
    this.drawChunkFiles(graphics, chunkFiles);

    const container = new Container();
    container.addChild(graphics);
    container.visible = false;
    this.fileLayer.addChild(container);

    return {
      key,
      container,
      graphics,
      files: chunkFiles,
      bounds: {
        x: Number.isFinite(minX) ? minX : 0,
        y: Number.isFinite(minY) ? minY : 0,
        width: Math.max(0, maxX - minX),
        height: Math.max(0, maxY - minY),
      },
      fileCount: chunkFiles.length,
    };
  }

  private drawChunkFiles(graphics: Graphics, files: readonly FileBox[]): void {
    graphics.clear();
    const byColor = new Map<number, FileBox[]>();

    for (const file of files) {
      const color = this.colorForFile(file.id);
      const bucket = byColor.get(color);
      if (bucket) bucket.push(file);
      else byColor.set(color, [file]);
    }

    for (const [color, colorFiles] of byColor) {
      for (const file of colorFiles) {
        graphics.rect(file.x, file.y, file.width, file.height);
      }
      graphics.fill({ color, alpha: this.palette.fileAlpha });
    }
  }

  private colorForFile(id: string): number {
    const node = this.dataset?.byId.get(id);
    if (!node || node.type !== "file") return FILE_COLORS.other;
    return fileColor(this.colorMode, node, this.gitStatuses.get(id));
  }

  private computeFolderGitStatuses(): ReadonlyMap<string, GitFileStatus> | null {
    const dataset = this.dataset;
    if (!dataset || this.gitStatuses.size === 0) return null;

    const memo = new Map<string, GitFileStatus | undefined>();
    const resolve = (id: string): GitFileStatus | undefined => {
      if (memo.has(id)) return memo.get(id);
      const node = dataset.byId.get(id);
      if (!node || node.type !== "folder") {
        memo.set(id, undefined);
        return undefined;
      }
      const statuses: GitFileStatus[] = [];
      for (const fileId of node.childFileIds) {
        const status = this.gitStatuses.get(fileId);
        if (status) statuses.push(status);
      }
      for (const childId of node.childFolderIds) {
        const status = resolve(childId);
        if (status) statuses.push(status);
      }
      const status = worstGitStatus(statuses);
      memo.set(id, status);
      return status;
    };

    const result = new Map<string, GitFileStatus>();
    for (const folder of dataset.folders) {
      const status = resolve(folder.id);
      if (status) result.set(folder.id, status);
    }
    return result;
  }

  private updateLabels(
    camera: Camera,
    profile: LodProfile,
    visibleFolders: readonly FolderBox[],
    visibleFiles: readonly FileBox[],
  ): void {
    this.folderLabels.begin();
    this.folderMeta.begin();
    this.fileLabels.begin();
    this.fileMeta.begin();

    const dataset = this.dataset;
    if (!dataset) {
      this.folderLabels.end();
      this.folderMeta.end();
      this.fileLabels.end();
      this.fileMeta.end();
      return;
    }
    this.labelGrid.reset();

    for (const folder of visibleFolders) {
      // Depth is not a quality criterion: a large deep folder deserves its
      // name just as much as a large shallow one. The size check and the
      // collision grid below keep the label count under control.
      if (folder.isRoot) continue;
      const node = dataset.byId.get(folder.id);
      if (!node || node.type !== "folder") continue;

      const screenX = (folder.x - camera.x) * camera.zoom + camera.width / 2;
      const screenY = (folder.y - camera.y) * camera.zoom + camera.height / 2;
      const screenWidth = folder.width * camera.zoom;
      const screenHeight = folder.height * camera.zoom;
      if (screenWidth < 54 || screenHeight < 18) continue;
      if (screenX > camera.width || screenY > camera.height) continue;
      if (screenX + screenWidth < 0 || screenY + screenHeight < 0) continue;

      const maxWidth = screenWidth - 16;
      const label = this.fitLabelCached(node.name, maxWidth, "folder");
      const labelWidth = Math.min(maxWidth, label.length * 7.1 + 2);
      const labelScreenX = Math.round(screenX + 8);
      const labelScreenY = Math.round(screenY + 7);
      if (
        !this.claimLabelRect({
          x: labelScreenX,
          y: labelScreenY,
          width: labelWidth,
          height: 15,
        })
      ) {
        continue;
      }
      this.folderLabels.place(
        label,
        this.labelWorldX(camera, labelScreenX),
        this.labelWorldY(camera, labelScreenY),
      );

      // Two text lines only fit when the folder header is tall enough on
      // screen; otherwise the count would cover the child files.
      const showMeta =
        screenWidth > 120 &&
        screenHeight > 54 &&
        folder.headerHeight * camera.zoom >= 26 &&
        (folder.depth <= 2 || profile.level === "near");
      if (showMeta) {
        const meta = this.folderMetaLabel(node);
        const metaLabel = this.fitLabelCached(meta, maxWidth, "meta");
        const metaWidth = Math.min(maxWidth, metaLabel.length * 5.9 + 2);
        const metaScreenY = Math.round(screenY + 24);
        if (
          this.claimLabelRect({
            x: labelScreenX,
            y: metaScreenY,
            width: metaWidth,
            height: 13,
          })
        ) {
          this.folderMeta.place(
            metaLabel,
            this.labelWorldX(camera, labelScreenX),
            this.labelWorldY(camera, metaScreenY),
          );
        }
      }
    }

    if (profile.showFileLabels) {
      for (const file of visibleFiles) {
        const node = dataset.byId.get(file.id);
        if (!node || node.type !== "file") continue;

        const screenX = (file.x - camera.x) * camera.zoom + camera.width / 2;
        const screenY = (file.y - camera.y) * camera.zoom + camera.height / 2;
        const screenWidth = file.width * camera.zoom;
        const screenHeight = file.height * camera.zoom;
        if (screenWidth < 74 || screenHeight < 38) continue;
        if (screenX > camera.width || screenY > camera.height) continue;
        if (screenX + screenWidth < 0 || screenY + screenHeight < 0) continue;

        const maxWidth = screenWidth - 14;
        const label = this.fitLabelCached(node.name, maxWidth, "file");
        const labelScreenX = Math.round(screenX + 7);
        const labelScreenY = Math.round(screenY + 6);
        if (
          !this.claimLabelRect({
            x: labelScreenX,
            y: labelScreenY,
            width: Math.min(maxWidth, label.length * 6.4 + 2),
            height: 14,
          })
        ) {
          continue;
        }
        this.fileLabels.place(
          label,
          this.labelWorldX(camera, labelScreenX),
          this.labelWorldY(camera, labelScreenY),
        );
        if (screenHeight > 46) {
          const meta = this.fileMetaLabel(node);
          const metaLabel = this.fitLabelCached(meta, maxWidth, "meta");
          const metaScreenY = Math.round(screenY + 21);
          if (
            this.claimLabelRect({
              x: labelScreenX,
              y: metaScreenY,
              width: Math.min(maxWidth, metaLabel.length * 5.7 + 2),
              height: 12,
            })
          ) {
            this.fileMeta.place(
              metaLabel,
              this.labelWorldX(camera, labelScreenX),
              this.labelWorldY(camera, metaScreenY),
            );
          }
        }
      }
    }

    this.folderLabels.end();
    this.folderMeta.end();
    this.fileLabels.end();
    this.fileMeta.end();
  }

  private claimLabelRect(rect: Rect): boolean {
    return this.labelGrid.claim(rect, 2);
  }

  private labelWorldX(camera: Camera, screenX: number): number {
    return camera.x + (screenX - camera.width / 2) / camera.zoom;
  }

  private labelWorldY(camera: Camera, screenY: number): number {
    return camera.y + (screenY - camera.height / 2) / camera.zoom;
  }

  private fitLabelCached(
    value: string,
    maxWidth: number,
    font: "folder" | "file" | "meta",
  ): string {
    const width = Math.round(maxWidth);
    let byValue = this.labelFitCache.get(font);
    if (!byValue) {
      byValue = new Map();
      this.labelFitCache.set(font, byValue);
    }
    let byWidth = byValue.get(value);
    if (!byWidth) {
      byWidth = new Map();
      byValue.set(value, byWidth);
    }
    const cached = byWidth.get(width);
    if (cached !== undefined) return cached;
    const fitted = fitLabel(value, width, font);
    if (this.labelFitCount >= 8_192) {
      this.labelFitCache.clear();
      this.labelFitCount = 0;
    }
    byWidth.set(width, fitted);
    this.labelFitCount += 1;
    return fitted;
  }

  private folderMetaLabel(folder: FolderNode): string {
    const cached = this.folderMetaCache.get(folder.id);
    if (
      cached &&
      cached.files === folder.stats.files &&
      cached.bytes === folder.stats.totalBytes
    ) {
      return cached.value;
    }
    const value =
      folder.stats.files.toLocaleString("fr-FR") +
      " " +
      plural(folder.stats.files, "fichier") +
      " · " +
      formatBytes(folder.stats.totalBytes);
    if (this.folderMetaCache.size >= 4_096) {
      const oldest = this.folderMetaCache.keys().next();
      if (!oldest.done) this.folderMetaCache.delete(oldest.value);
    }
    this.folderMetaCache.set(folder.id, {
      files: folder.stats.files,
      bytes: folder.stats.totalBytes,
      value,
    });
    return value;
  }

  private fileMetaLabel(file: FileNode): string {
    const cached = this.fileMetaCache.get(file.id);
    if (cached && cached.extension === file.extension && cached.size === file.size) {
      return cached.value;
    }
    const value = file.extension + " · " + formatBytes(file.size);
    if (this.fileMetaCache.size >= 4_096) {
      const oldest = this.fileMetaCache.keys().next();
      if (!oldest.done) this.fileMetaCache.delete(oldest.value);
    }
    this.fileMetaCache.set(file.id, {
      extension: file.extension,
      size: file.size,
      value,
    });
    return value;
  }

  private rememberLabels(
    camera: Camera,
    profile: LodProfile,
    visibleFolders: readonly FolderBox[],
    visibleFiles: readonly FileBox[],
  ): void {
    const state = this.labelState;
    state.x = camera.x;
    state.y = camera.y;
    state.zoom = camera.zoom;
    state.width = camera.width;
    state.height = camera.height;
    state.level = profile.level;
    state.folderDepth = profile.folderLabelMaxDepth;
    state.folders = visibleFolders.length;
    state.files = visibleFiles.length;
    state.revision = this.screenRevision;
  }

  private repaintAllChunks(): void {
    for (const chunk of this.chunks) {
      if (chunk.container.visible) {
        this.drawChunkFiles(chunk.graphics, chunk.files);
        this.dirtyChunks.delete(chunk.key);
      } else {
        this.dirtyChunks.add(chunk.key);
      }
    }
  }

  private repaintChunks(ids: ReadonlySet<string>): void {
    for (const chunk of this.chunks) {
      if (!chunk.files.some((file) => ids.has(file.id))) continue;
      if (chunk.container.visible) {
        this.drawChunkFiles(chunk.graphics, chunk.files);
        this.dirtyChunks.delete(chunk.key);
      } else {
        this.dirtyChunks.add(chunk.key);
      }
    }
  }

  /**
   * Folder borders live in world space. They are rebuilt only when the LOD or
   * the zoom changes meaningfully: panning is handled by the world transform.
   */
  private drawFolderOutlines(profile: LodProfile, zoom: number, settled: boolean): void {
    const state = this.outlineState;
    if (state && state.level === profile.level && state.revision === this.screenRevision) {
      // During motion the line width scales with the world transform; rebuild
      // only once the camera is still (or after an extreme zoom).
      if (!settled && Math.abs(zoom - state.zoom) / state.zoom < 0.5) return;
      if (settled && Math.abs(zoom - state.zoom) / state.zoom < 0.005) return;
    }
    this.outlineState = { zoom, level: profile.level, revision: this.screenRevision };

    const graphics = this.folderScreen;
    graphics.clear();
    const far = profile.level === "far";
    const lineWidth = 1 / zoom;
    const inset = 0.5 / zoom;
    const strokeAlpha = far
      ? this.palette.folderScreenStrokeFar
      : profile.level === "mid"
        ? this.palette.folderScreenStrokeMid
        : this.palette.folderScreenStrokeNear;

    for (const folder of this.folderBoxes) {
      if (folder.isRoot || folder.depth === 0 || folder.depth > profile.folderMaxDepth) {
        continue;
      }
      const accent = this.folderColors.get(folder.id) ?? folderAccent(folder.id);
      const depthScale = folder.depth <= 1 ? 1 : folder.depth === 2 ? 0.82 : 0.64;
      if (far) {
        graphics.rect(folder.x, folder.y, folder.width, folder.height).fill({
          color: accent,
          alpha: this.palette.folderScreenFillAlpha * depthScale,
        });
      }
      graphics
        .rect(
          folder.x + inset,
          folder.y + inset,
          Math.max(0, folder.width - inset * 2),
          Math.max(0, folder.height - inset * 2),
        )
        .stroke({
          width: lineWidth,
          color: accent,
          alpha: strokeAlpha * depthScale,
        });
    }
  }

  private drawOverlay(camera: Camera): void {
    const graphics = this.overlay;
    graphics.clear();
    const now = performance.now();

    if (this.hoverId && this.hoverId !== this.selectionId) {
      const box = this.boxes.get(this.hoverId);
      if (box) {
        const screen = this.projectBox(box, camera);
        if (this.isOnScreen(screen, camera)) {
          graphics
            .roundRect(screen.x, screen.y, screen.width, screen.height, 3)
            .fill({ color: this.palette.accent, alpha: 0.055 });
          graphics
            .roundRect(screen.x + 0.5, screen.y + 0.5, screen.width - 1, screen.height - 1, 3)
            .stroke({ width: 1.5, color: this.palette.hoverOutline, alpha: 0.9 });
        }
      }
    }

    if (this.selectionId) {
      const box = this.boxes.get(this.selectionId);
      if (box) {
        const screen = this.projectBox(box, camera);
        if (this.isOnScreen(screen, camera)) {
          graphics
            .roundRect(screen.x, screen.y, screen.width, screen.height, 3)
            .fill({ color: this.palette.accent, alpha: 0.07 });
          graphics
            .roundRect(screen.x - 2, screen.y - 2, screen.width + 4, screen.height + 4, 4)
            .stroke({ width: 2, color: this.palette.accent, alpha: 1 });
          graphics
            .roundRect(screen.x - 4, screen.y - 4, screen.width + 8, screen.height + 8, 5)
            .stroke({ width: 1, color: this.palette.accent, alpha: 0.32 });
        }
      }
    }

    if (this.pulses.length > 0) {
      this.prunePulses(now);
      for (const pulse of this.pulses) {
        const box = this.boxes.get(pulse.id);
        if (!box) continue;
        const screen = this.projectBox(box, camera);
        if (!this.isOnScreen(screen, camera)) continue;
        const progress = Math.min(1, Math.max(0, (now - pulse.start) / pulse.duration));
        const alpha = 1 - progress;
        const spread = 2 + progress * 8;
        graphics
          .roundRect(
            screen.x - spread,
            screen.y - spread,
            screen.width + spread * 2,
            screen.height + spread * 2,
            5,
          )
          .stroke({ width: 2, color: pulse.color, alpha: 0.9 * alpha });
        graphics
          .roundRect(screen.x, screen.y, screen.width, screen.height, 3)
          .fill({ color: pulse.color, alpha: 0.1 * alpha });
      }
    }
  }

  private projectBox(box: LayoutBox, camera: Camera): Rect {
    return {
      x: (box.x - camera.x) * camera.zoom + camera.width / 2,
      y: (box.y - camera.y) * camera.zoom + camera.height / 2,
      width: box.width * camera.zoom,
      height: box.height * camera.zoom,
    };
  }

  private isOnScreen(rect: Rect, camera: Camera): boolean {
    return (
      rect.x < camera.width &&
      rect.x + rect.width > 0 &&
      rect.y < camera.height &&
      rect.y + rect.height > 0
    );
  }
}

/** Resolved theme published by `applyTheme` on `<html data-theme>`. */
function readDocumentTheme(): ResolvedTheme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function chunkKey(file: FileBox): string {
  return Math.floor(file.x / CHUNK_SIZE) + ":" + Math.floor(file.y / CHUNK_SIZE);
}

function sameGitStatuses(
  left: ReadonlyMap<string, GitFileStatus>,
  right: ReadonlyMap<string, GitFileStatus>,
): boolean {
  if (left === right) return true;
  if (left.size !== right.size) return false;
  for (const [id, status] of left) {
    if (right.get(id) !== status) return false;
  }
  return true;
}

function changedGitStatusIds(
  previous: ReadonlyMap<string, GitFileStatus>,
  next: ReadonlyMap<string, GitFileStatus>,
): ReadonlySet<string> {
  const changed = new Set<string>();
  for (const [id, status] of previous) {
    if (next.get(id) !== status) changed.add(id);
  }
  for (const [id, status] of next) {
    if (previous.get(id) !== status) changed.add(id);
  }
  return changed;
}
