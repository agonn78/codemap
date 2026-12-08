import { Application } from "pixi.js";
import type {
  CodeMapDataset,
  HitResult,
  LodProfile,
  MapColorMode,
  MapSelection,
  MapSnapshot,
  GitFileStatus,
  Vec2,
} from "../../types";
import type { FileBox, FolderBox, LayoutResult, LayoutStrategy } from "../../types/layout";
import { Camera } from "../camera/Camera";
import { CameraAnimation } from "../camera/CameraAnimation";
import { CameraController } from "../camera/CameraController";
import { DEFAULT_ZOOM_SPEED, sanitizeZoomSpeed } from "../camera/zoomSpeed";
import { DEFAULT_PAN_SPEED, sanitizePanSpeed } from "../camera/panSpeed";
import { DEFAULT_SCROLL_MODE, sanitizeScrollMode, type ScrollMode } from "../camera/scrollMode";
import { panStepForKey } from "../camera/keyboardPan";
import { zoomActionForKey } from "../camera/keyboardZoom";
import {
  BoxSpatialIndex,
  FileSpatialIndex,
  rectContainsPoint,
} from "../layout/SpatialIndex";
import { IncrementalTreemapLayoutStrategy } from "../layout/IncrementalTreemapLayoutStrategy";
import { LayoutCancelledError, LayoutRunner } from "../layout/LayoutRunner";
import { resolveLod } from "../lod/lod";
import { MapRenderer } from "../renderer/MapRenderer";
import { CANVAS_BACKGROUND } from "../renderer/theme";
import { FpsMeter } from "./FpsMeter";
import { IS_SAFARI } from "../../utils/platform";

export interface MapEngineCallbacks {
  readonly onSnapshot: (snapshot: MapSnapshot) => void;
  readonly onSelection: (selection: MapSelection | null) => void;
  readonly onLayout: (layout: LayoutResult, dataset: CodeMapDataset) => void;
  readonly onLayoutStatus?: (busy: boolean) => void;
  readonly onActivate?: (selection: MapSelection, target: CameraStateInput) => void;
  readonly onError: (message: string) => void;
}

export interface MapEngineOptions {
  readonly layoutStrategy?: LayoutStrategy;
  readonly useLayoutWorker?: boolean;
  readonly maxDevicePixelRatio?: number;
  readonly instancedFiles?: boolean;
}

/** One rendered frame, delivered synchronously after the PixiJS render pass. */
export interface MapFrame {
  readonly camera: import("../../types").CameraState;
  readonly profile: LodProfile;
  readonly files: readonly FileBox[];
  readonly folders: readonly FolderBox[];
}

export type FrameListener = (frame: MapFrame) => void;

export interface DatasetLoadOptions {
  readonly preserveCamera?: boolean;
  readonly preserveSelection?: boolean;
}

export interface CameraStateInput {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

const SNAPSHOT_INTERVAL_MS = IS_SAFARI ? 200 : 120;
const IDLE_STOP_MS = 1_200;

/**
 * Owns the map lifecycle: Pixi application, camera, culling, input and HUD
 * snapshots. Business data remains in the plain dataset/layout structures.
 */
export class MapEngine {
  private readonly camera = new Camera();
  private readonly animation = new CameraAnimation();
  private readonly fps = new FpsMeter();
  private readonly layoutRunner: LayoutRunner;
  private readonly callbacks: MapEngineCallbacks;
  private readonly maxDevicePixelRatio: number;
  private readonly instancedFiles: boolean;
  private zoomSpeed = DEFAULT_ZOOM_SPEED;
  private panSpeed = DEFAULT_PAN_SPEED;
  private scrollMode: ScrollMode = DEFAULT_SCROLL_MODE;
  private colorMode: MapColorMode = "language";
  private gitStatuses: ReadonlyMap<string, GitFileStatus> = new Map();

  private app: Application | null = null;
  private renderer: MapRenderer | null = null;
  private controller: CameraController | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private dataset: CodeMapDataset | null = null;
  private layout: LayoutResult | null = null;
  private spatialIndex: FileSpatialIndex | null = null;
  private folderIndex: BoxSpatialIndex<FolderBox> | null = null;
  private pendingDataset: CodeMapDataset | null = null;
  private pendingOptions: DatasetLoadOptions = {};
  private mounted = false;
  private destroyed = false;
  private dirty = true;
  private ready = false;

  private readonly visibleFolders: FolderBox[] = [];
  private readonly folderScratch: FolderBox[] = [];
  private readonly visibleFiles: FileBox[] = [];
  private readonly hitScratch: FileBox[] = [];
  private profile: LodProfile = resolveLod(1);
  private chunksVisible = 0;
  private buildMs = 0;
  private lastSnapshotAt = 0;
  private lastRenderedAt = 0;
  private snapshotPending = false;
  private tickerStopped = false;
  private hoveredId: string | null = null;
  private selection: MapSelection | null = null;
  private layoutRequestId = 0;
  private datasetIdentity = "";
  private readonly frameListeners = new Set<FrameListener>();

  constructor(
    private readonly host: HTMLElement,
    callbacks: MapEngineCallbacks,
    options: MapEngineOptions = {},
  ) {
    this.callbacks = callbacks;
    const fallbackStrategy =
      options.layoutStrategy ?? new IncrementalTreemapLayoutStrategy();
    this.layoutRunner = new LayoutRunner({
      fallbackStrategy,
      useWorker: options.useLayoutWorker ?? options.layoutStrategy === undefined,
    });
    this.maxDevicePixelRatio = options.maxDevicePixelRatio ?? (IS_SAFARI ? 1.5 : 2);
    this.instancedFiles = options.instancedFiles !== false;
  }

  async mount(): Promise<void> {
    if (this.mounted || this.destroyed) return;

    const app = new Application();
    const size = this.hostSize();
    try {
      await app.init({
        width: size.width,
        height: size.height,
        background: CANVAS_BACKGROUND,
        antialias: !IS_SAFARI,
        resolution: Math.min(window.devicePixelRatio || 1, this.maxDevicePixelRatio),
        autoDensity: true,
        powerPreference: "high-performance",
        preference: this.instancedFiles ? "webgl" : undefined,
      });
    } catch (error) {
      this.callbacks.onError(
        "Impossible d'initialiser PixiJS : " +
          (error instanceof Error ? error.message : String(error)),
      );
      return;
    }

    if (this.destroyed) {
      app.destroy({ removeView: true }, { children: true, texture: true });
      return;
    }

    this.app = app;
    this.mounted = true;
    this.ready = true;
    // The instanced path uses WebGL instanced attributes. WebGPU and canvas
    // fallbacks keep the historical Graphics renderer.
    const rendererName = (app.renderer as unknown as { name?: string }).name;
    const useInstanced = this.instancedFiles && rendererName === "webgl";
    app.canvas.className = "codemap-canvas";
    app.canvas.setAttribute("aria-label", "Carte interactive du projet");
    app.canvas.setAttribute("role", "application");
    app.canvas.dataset.renderer = useInstanced ? "instanced" : "graphics";
    this.host.appendChild(app.canvas);

    this.renderer = new MapRenderer(app, useInstanced);
    this.renderer.setColorMode(this.colorMode, this.gitStatuses);
    this.camera.setViewport(size.width, size.height);
    this.resize();
    this.attachInput(app.canvas);
    this.attachResizeObserver();
    this.attachKeyboard();
    document.addEventListener("visibilitychange", this.handleVisibility);

    app.ticker.add(this.tick);
    this.requestRender();

    const pending = this.pendingDataset;
    const pendingOptions = this.pendingOptions;
    this.pendingDataset = null;
    this.pendingOptions = {};
    if (pending) this.loadDataset(pending, pendingOptions);
    else this.emitSnapshot(true);
  }

  loadDataset(dataset: CodeMapDataset, options: DatasetLoadOptions = {}): void {
    if (this.destroyed) return;
    const identity = [
      dataset.source ?? "",
      dataset.projectId ?? "",
      dataset.rootId,
      dataset.seed ?? "",
    ].join("|");
    if (this.datasetIdentity !== identity) {
      this.layoutRunner.reset();
      this.datasetIdentity = identity;
    }
    if (!this.ready || !this.renderer) {
      this.pendingDataset = dataset;
      this.pendingOptions = options;
      return;
    }

    const requestId = ++this.layoutRequestId;
    this.callbacks.onLayoutStatus?.(true);
    this.layoutRunner
      .compute(dataset)
      .then((layout) => {
        if (this.destroyed || requestId !== this.layoutRequestId) return;
        this.applyLayout(dataset, layout, options);
      })
      .catch((error: unknown) => {
        if (this.destroyed || requestId !== this.layoutRequestId) return;
        if (error instanceof LayoutCancelledError) return;
        try {
          const layout = this.layoutRunner.computeSync(dataset);
          this.applyLayout(dataset, layout, options);
        } catch (fallbackError) {
          this.callbacks.onError(
            "Calcul de la carte impossible : " +
              (fallbackError instanceof Error ? fallbackError.message : String(fallbackError)),
          );
        }
      })
      .finally(() => {
        if (!this.destroyed && requestId === this.layoutRequestId) {
          this.callbacks.onLayoutStatus?.(false);
        }
      });
  }

  private applyLayout(
    dataset: CodeMapDataset,
    layout: LayoutResult,
    options: DatasetLoadOptions,
  ): void {
    if (!this.renderer) return;
    const previousSelection = options.preserveSelection ? this.selection : null;
    const buildStarted = performance.now();
    const spatialIndex = new FileSpatialIndex(layout.files, layout.bounds);
    const folderIndex = new BoxSpatialIndex<FolderBox>(layout.folders, layout.bounds, 1_024);
    this.renderer.setLayout(layout, dataset);
    const buildMs = performance.now() - buildStarted;

    this.dataset = dataset;
    this.layout = layout;
    this.spatialIndex = spatialIndex;
    this.folderIndex = folderIndex;
    this.buildMs = buildMs;
    if (!options.preserveCamera) {
      this.camera.fitRect(layout.bounds, 56, 2.5);
    }
    this.camera.ensureValid(layout.bounds);
    this.profile = resolveLod(this.camera.zoom);
    this.animation.cancel();
    this.hoveredId = null;
    this.renderer.setHover(null);

    let nextSelection: MapSelection | null = null;
    if (previousSelection && layout.boxes.has(previousSelection.id)) {
      nextSelection = previousSelection;
    }
    this.selection = nextSelection;
    this.renderer.setSelection(nextSelection?.id ?? null);
    this.visibleFolders.length = 0;
    this.folderScratch.length = 0;
    this.visibleFiles.length = 0;
    this.hitScratch.length = 0;
    this.requestRender();
    this.lastSnapshotAt = 0;

    this.callbacks.onSelection(nextSelection);
    this.callbacks.onLayout(layout, dataset);
    this.emitSnapshot(true);
  }

  recenter(): CameraStateInput | null {
    if (!this.layout) return null;
    const target = this.camera.computeFitTarget(this.layout.bounds, 56, 2.5);
    this.animation.start(this.camera, target, 380);
    this.requestRender();
    return target;
  }

  zoomIn(): void {
    this.zoomBy(1.6);
  }

  zoomOut(): void {
    this.zoomBy(1 / 1.6);
  }

  setZoomSpeed(speed: number): void {
    this.zoomSpeed = sanitizeZoomSpeed(speed);
    this.controller?.setZoomSpeed(this.zoomSpeed);
  }

  setPanSpeed(speed: number): void {
    this.panSpeed = sanitizePanSpeed(speed);
    this.controller?.setPanSpeed(this.panSpeed);
  }

  setScrollMode(mode: ScrollMode): void {
    this.scrollMode = sanitizeScrollMode(mode);
    this.controller?.setScrollMode(this.scrollMode);
  }

  setColorMode(
    mode: MapColorMode,
    gitStatuses?: ReadonlyMap<string, GitFileStatus>,
  ): void {
    this.colorMode = mode;
    if (gitStatuses) this.gitStatuses = gitStatuses;
    this.renderer?.setColorMode(this.colorMode, this.gitStatuses);
    this.requestRender();
  }

  zoomBy(factor: number, anchor?: Vec2): void {
    this.animation.cancel();
    const target = this.camera.computeZoomAtTarget(factor, anchor ?? this.viewportCenter());
    this.animation.start(this.camera, target, 160);
    this.requestRender();
  }

  navigateTo(worldX: number, worldY: number): CameraStateInput {
    this.animation.cancel();
    this.camera.centerOn(worldX, worldY);
    this.requestRender();
    return { x: this.camera.x, y: this.camera.y, zoom: this.camera.zoom };
  }

  focusNode(id: string): CameraStateInput | null {
    if (!this.layout) return null;
    const box = this.layout.boxes.get(id);
    if (!box) return null;

    const selection = this.selectionFor(id, box.kind);
    this.setSelection(selection);
    const padding = box.kind === "file" ? 120 : 80;
    const fitted = this.camera.computeFitTarget(box, padding, box.kind === "file" ? 1.6 : 1.9);
    const target = {
      ...fitted,
      zoom: Math.max(fitted.zoom, box.kind === "file" ? 0.7 : 0.3),
    };
    this.animation.start(this.camera, target, 460);
    this.requestRender();
    return target;
  }

  select(id: string | null): void {
    if (!id) {
      this.setSelection(null);
      return;
    }
    const box = this.layout?.boxes.get(id);
    if (!box) return;
    this.setSelection(this.selectionFor(id, box.kind));
  }

  getLayout(): LayoutResult | null {
    return this.layout;
  }

  getSnapshot(): MapSnapshot | null {
    if (!this.dataset || !this.layout) return null;
    return this.makeSnapshot();
  }

  getCamera(): Camera {
    return this.camera;
  }

  /**
   * Subscribes to the render loop. Listeners run after PixiJS has drawn the
   * frame, which makes them the right place to position a DOM overlay. The
   * callback is synchronous: keep it cheap and do not allocate per frame.
   */
  onFrame(listener: FrameListener): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  /** Visible file boxes from the last render pass (margin culling included). */
  getVisibleFiles(): readonly FileBox[] {
    return this.visibleFiles;
  }

  getProfile(): LodProfile {
    return this.profile;
  }

  pulseFile(fileId: string, color: string): void {
    const parsed = Number.parseInt(color.replace("#", ""), 16);
    this.renderer?.pulseFile(
      fileId,
      Number.isFinite(parsed) ? parsed : 0x8ab4ff,
    );
    this.requestRender();
  }

  setCameraState(state: CameraStateInput): void {
    if (
      !Number.isFinite(state.x) ||
      !Number.isFinite(state.y) ||
      !Number.isFinite(state.zoom) ||
      state.zoom <= 0
    ) {
      return;
    }
    this.animation.cancel();
    this.camera.setState(state);
    this.requestRender();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.layoutRequestId += 1;
    this.layoutRunner.destroy();

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controller?.destroy();
    this.controller = null;
    this.detachKeyboard();
    this.detachInput();
    document.removeEventListener("visibilitychange", this.handleVisibility);

    if (this.app) {
      this.app.ticker.remove(this.tick);
      this.renderer?.destroy();
      this.renderer = null;
      this.app.destroy({ removeView: true }, { children: true, texture: true });
      this.app = null;
    }

    this.dataset = null;
    this.layout = null;
    this.spatialIndex = null;
    this.folderIndex = null;
    this.pendingDataset = null;
    this.pendingOptions = {};
    this.visibleFiles.length = 0;
    this.visibleFolders.length = 0;
    this.folderScratch.length = 0;
    this.hitScratch.length = 0;
    this.selection = null;
    this.hoveredId = null;
    this.datasetIdentity = "";
    this.mounted = false;
    this.ready = false;
  }

  private tick = (): void => {
    if (!this.app || !this.renderer || !this.layout || !this.dataset) {
      this.fps.add(this.app?.ticker.deltaMS ?? 16.7);
      return;
    }

    this.fps.add(this.app.ticker.deltaMS);
    const now = performance.now();
    if (this.animation.update(now, this.camera)) this.dirty = true;
    if (this.renderer?.hasPulses()) this.dirty = true;

    let updated = false;
    if (this.dirty) {
      this.profile = resolveLod(this.camera.zoom);
      this.cull(this.profile);
      const result = this.renderer.update(
        this.camera,
        this.profile,
        this.visibleFolders,
        this.visibleFiles,
        this.camera.zoom,
      );
      this.chunksVisible = result.chunksVisible;
      this.dirty = false;
      updated = true;
    }

    if (updated && this.frameListeners.size > 0 && this.layout) {
      const frame: MapFrame = {
        camera: this.camera.snapshot(),
        profile: this.profile,
        files: this.visibleFiles,
        folders: this.visibleFolders,
      };
      for (const listener of this.frameListeners) {
        try {
          listener(frame);
        } catch {
          // A broken overlay must never stop the map ticker.
        }
      }
    }

    if (updated) {
      this.lastRenderedAt = now;
      this.emitSnapshot(false, now);
    } else if (
      !this.animation.running &&
      now - this.lastRenderedAt >= IDLE_STOP_MS
    ) {
      if (this.snapshotPending) this.emitSnapshot(true, now);
      this.app.ticker.stop();
      this.tickerStopped = true;
    }
  };

  private wakeTicker(): void {
    if (
      this.tickerStopped &&
      this.app &&
      (typeof document === "undefined" || !document.hidden)
    ) {
      this.tickerStopped = false;
      this.app.ticker.start();
    }
  }

  private requestRender(): void {
    this.dirty = true;
    this.wakeTicker();
  }

  private emitSnapshot(force: boolean, now = performance.now()): void {
    if (!this.dataset || !this.layout) return;
    if (!force && now - this.lastSnapshotAt < SNAPSHOT_INTERVAL_MS) {
      this.snapshotPending = true;
      return;
    }
    this.snapshotPending = false;
    this.lastSnapshotAt = now;
    this.callbacks.onSnapshot(this.makeSnapshot());
  }

  private makeSnapshot(): MapSnapshot {
    const dataset = this.dataset;
    const layout = this.layout;
    if (!dataset || !layout) throw new Error("Snapshot demandé sans dataset.");
    return {
      camera: this.camera.snapshot(),
      viewportWorld: this.camera.getVisibleWorldRect(),
      lod: this.profile.level,
      lodLabel: this.profile.label,
      visibleFiles: this.visibleFiles.length,
      visibleFolders: this.visibleFolders.length,
      totalFiles: dataset.stats.files,
      totalFolders: dataset.stats.folders,
      frameRate: this.fps.fps,
      layoutMs: layout.durationMs,
      layoutMode: layout.mode ?? "full",
      layoutSource: layout.source ?? "unknown",
      buildMs: this.buildMs,
      chunksVisible: this.chunksVisible,
      chunksTotal: this.renderer?.getChunkCount() ?? 0,
    };
  }

  private cull(profile: LodProfile): void {
    const layout = this.layout;
    if (!layout) return;

    const viewport = this.camera.getVisibleWorldRect(40);
    this.visibleFolders.length = 0;
    if (this.folderIndex) {
      this.folderScratch.length = 0;
      this.folderIndex.query(viewport, this.folderScratch);
      for (const folder of this.folderScratch) {
        if (folder.isRoot || folder.depth > profile.folderMaxDepth) continue;
        this.visibleFolders.push(folder);
      }
    } else {
      for (const folder of layout.folders) {
        if (folder.isRoot || folder.depth > profile.folderMaxDepth) continue;
        if (
          folder.x < viewport.x + viewport.width &&
          folder.x + folder.width > viewport.x &&
          folder.y < viewport.y + viewport.height &&
          folder.y + folder.height > viewport.y
        ) {
          this.visibleFolders.push(folder);
        }
      }
    }

    this.visibleFiles.length = 0;
    if (profile.showFiles && this.spatialIndex) {
      this.spatialIndex.query(viewport, this.visibleFiles);
    }
  }

  private hitTest(screen: Vec2): HitResult | null {
    if (!this.layout || !this.spatialIndex || !this.dataset) return null;
    const world = this.camera.screenToWorld(screen.x, screen.y);
    const profile = resolveLod(this.camera.zoom);

    if (profile.showFiles) {
      this.hitScratch.length = 0;
      this.spatialIndex.query(
        { x: world.x, y: world.y, width: 0.5, height: 0.5 },
        this.hitScratch,
      );
      const file = this.hitScratch.find((box) => rectContainsPoint(box, world.x, world.y));
      if (file) return { id: file.id, kind: "file", box: file };
    }

    let deepest: FolderBox | null = null;
    for (const folder of this.layout.folders) {
      if (folder.isRoot || folder.depth > profile.folderMaxDepth) continue;
      if (!rectContainsPoint(folder, world.x, world.y)) continue;
      if (!deepest || folder.depth > deepest.depth) deepest = folder;
    }
    return deepest ? { id: deepest.id, kind: "folder", box: deepest } : null;
  }

  private handleTap = (screen: Vec2): void => {
    const hit = this.hitTest(screen);
    if (!hit) {
      this.setSelection(null);
      return;
    }
    this.setSelection(this.selectionFor(hit.id, hit.kind));
  };

  private handleDoubleTap = (screen: Vec2): void => {
    const hit = this.hitTest(screen);
    if (hit) {
      const selection = this.selectionFor(hit.id, hit.kind);
      const target = this.focusNode(hit.id);
      if (target) this.callbacks.onActivate?.(selection, target);
      return;
    }
    this.animation.cancel();
    const target = this.camera.computeZoomAtTarget(1.9, screen);
    this.animation.start(this.camera, target, 300);
    this.requestRender();
  };

  private setSelection(selection: MapSelection | null): void {
    if (this.selection?.id === selection?.id) return;
    this.selection = selection;
    this.renderer?.setSelection(selection?.id ?? null);
    this.requestRender();
    this.callbacks.onSelection(selection);
  }

  private selectionFor(id: string, kind: "file" | "folder"): MapSelection {
    return { id, kind };
  }

  private attachInput(canvas: HTMLCanvasElement): void {
    this.controller = new CameraController(canvas, this.camera, {
      onChange: () => {
        this.animation.cancel();
        this.requestRender();
      },
      onTap: this.handleTap,
      onDoubleTap: this.handleDoubleTap,
      onInteractionStart: () => this.animation.cancel(),
    });
    this.controller.setZoomSpeed(this.zoomSpeed);
    this.controller.setPanSpeed(this.panSpeed);
    this.controller.setScrollMode(this.scrollMode);

    this.canvas = canvas;
    canvas.addEventListener("pointermove", this.handleHover);
    canvas.addEventListener("pointerleave", this.handlePointerLeave);
  }

  private handleHover = (event: PointerEvent): void => {
    if (event.buttons !== 0 || !this.layout) return;
    const rect = this.canvas?.getBoundingClientRect();
    if (!rect) return;
    const hit = this.hitTest({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    const nextId = hit?.id ?? null;
    if (nextId === this.hoveredId) return;
    this.hoveredId = nextId;
    this.renderer?.setHover(nextId);
    if (this.canvas) this.canvas.style.cursor = hit ? "pointer" : "grab";
    if (this.renderer) {
      this.renderer.redrawOverlay(this.camera);
      this.wakeTicker();
    }
  };

  private handlePointerLeave = (): void => {
    if (this.hoveredId === null) return;
    this.hoveredId = null;
    this.renderer?.setHover(null);
    if (this.canvas) this.canvas.style.cursor = "grab";
    if (this.renderer) this.renderer.redrawOverlay(this.camera);
  };

  private canvas: HTMLCanvasElement | null = null;

  private attachResizeObserver(): void {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
  }

  private resize(): void {
    if (!this.app) return;
    const size = this.hostSize();
    this.app.renderer.resize(size.width, size.height);
    this.camera.setViewport(size.width, size.height);
    this.requestRender();
  }

  private hostSize(): { width: number; height: number } {
    const rect = this.host.getBoundingClientRect();
    return {
      width: Math.max(1, Math.floor(rect.width || 960)),
      height: Math.max(1, Math.floor(rect.height || 640)),
    };
  }

  private viewportCenter(): Vec2 {
    return { x: this.camera.width / 2, y: this.camera.height / 2 };
  }

  private handleVisibility = (): void => {
    if (!this.app) return;
    if (document.hidden) {
      this.app.ticker.stop();
      this.tickerStopped = true;
      return;
    }
    if (this.tickerStopped) {
      this.tickerStopped = false;
      this.app.ticker.start();
    }
    this.requestRender();
  };

  private attachKeyboard(): void {
    window.addEventListener("keydown", this.handleKeyDown);
  }

  private detachKeyboard(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
  }

  private detachInput(): void {
    if (!this.canvas) return;
    this.canvas.removeEventListener("pointermove", this.handleHover);
    this.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
    this.canvas = null;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.dataset.codemapKeyboard === "true" ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const pan = panStepForKey(event.code, event.shiftKey, this.panSpeed);
    if (pan) {
      event.preventDefault();
      this.animation.cancel();
      this.camera.panByScreen(pan.x, pan.y);
      this.requestRender();
      return;
    }

    const zoomAction = zoomActionForKey(event.key);
    if (zoomAction) {
      event.preventDefault();
      if (zoomAction === "in") this.zoomIn();
      else this.zoomOut();
      return;
    }

    switch (event.key) {
      case "0":
      case "f":
      case "F":
        event.preventDefault();
        this.recenter();
        break;
      case "Escape":
        this.setSelection(null);
        break;
      default:
        break;
    }
  };
}
