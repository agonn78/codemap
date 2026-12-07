import { Application, Container, Graphics } from "pixi.js";
import type { Camera } from "../camera/Camera";
import type {
  CodeMapDataset,
  FileKind,
  FolderNode,
  LodProfile,
  Rect,
} from "../../types";
import type { FileBox, FolderBox, LayoutBox, LayoutResult } from "../../types/layout";
import { formatBytes, plural } from "../../utils/format";
import { fitLabel } from "./labelMetrics";
import { LabelPool } from "./LabelPool";
import { GridLayer } from "./GridLayer";
import {
  ACCENT,
  CANVAS_BACKGROUND,
  FILE_COLORS,
  LABEL_PRIMARY,
  LABEL_SECONDARY,
  folderAccent,
} from "./theme";

export interface RendererUpdateResult {
  readonly chunksVisible: number;
}

interface RenderChunk {
  readonly key: string;
  readonly container: Container;
  readonly bounds: Rect;
  readonly fileCount: number;
}

const CHUNK_SIZE = 1500;
const FILE_ALPHA = 0.62;
const FOLDER_FILL_ALPHA = 0.04;
const FOLDER_HEADER_ALPHA = 0.13;
const TEXT_RESOLUTION = 2;

export class MapRenderer {
  private readonly world = new Container();
  private readonly folderLayer = new Container();
  private readonly fileLayer = new Container();
  private readonly folderDepthLayers = new Map<number, Container>();
  private readonly labelLayer = new Container();
  private readonly overlay = new Graphics();
  private readonly folderScreen = new Graphics();
  private readonly grid = new GridLayer();

  private readonly folderLabels: LabelPool;
  private readonly folderMeta: LabelPool;
  private readonly fileLabels: LabelPool;
  private readonly fileMeta: LabelPool;

  private chunks: RenderChunk[] = [];
  private readonly chunkByKey = new Map<string, RenderChunk>();
  private boxes: ReadonlyMap<string, LayoutBox> = new Map();
  private dataset: CodeMapDataset | null = null;
  private selectionId: string | null = null;
  private hoverId: string | null = null;
  private readonly labelRects: Rect[] = [];

  constructor(private readonly app: Application) {
    this.world.addChild(this.folderLayer, this.fileLayer);
    this.app.stage.addChild(
      this.grid.graphics,
      this.world,
      this.folderScreen,
      this.labelLayer,
      this.overlay,
    );

    this.folderLabels = new LabelPool(
      this.labelLayer,
      { font: "folder", fontSize: 12, fill: LABEL_PRIMARY, fontWeight: "600", stroke: { color: 0x0b0e13, width: 3 } },
      TEXT_RESOLUTION,
    );
    this.folderMeta = new LabelPool(
      this.labelLayer,
      { font: "meta", fontSize: 10, fill: LABEL_SECONDARY, fontWeight: "400", stroke: { color: 0x0b0e13, width: 3 } },
      TEXT_RESOLUTION,
    );
    this.fileLabels = new LabelPool(
      this.labelLayer,
      { font: "file", fontSize: 11, fill: LABEL_PRIMARY, fontWeight: "500", stroke: { color: 0x0b0e13, width: 3 } },
      TEXT_RESOLUTION,
    );
    this.fileMeta = new LabelPool(
      this.labelLayer,
      { font: "meta", fontSize: 10, fill: LABEL_SECONDARY, fontWeight: "400", stroke: { color: 0x0b0e13, width: 3 } },
      TEXT_RESOLUTION,
    );
  }

  get background(): number {
    return CANVAS_BACKGROUND;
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
      this.selectionId = null;
      this.hoverId = null;
      this.buildFolders(layout.folders);
      this.buildFiles(layout.files);
      this.pruneTextTextureKeys();
      return;
    }

    const affectedChunks = this.collectAffectedChunks(layout, dataset);
    this.dataset = dataset;
    this.boxes = layout.boxes;
    this.clearFolders();
    this.buildFolders(layout.folders);

    if (affectedChunks === null) {
      this.clearFiles();
      this.buildFiles(layout.files);
      return;
    }
    if (affectedChunks.size > 0) {
      this.rebuildChunks(affectedChunks, layout.files);
    }
    this.pruneTextTextureKeys();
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
      const moved =
        !previous ||
        previous.x !== file.x ||
        previous.y !== file.y ||
        previous.width !== file.width ||
        previous.height !== file.height;
      if (moved || kindChanged) {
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

    this.world.position.set(width / 2 - camera.x * zoom, height / 2 - camera.y * zoom);
    this.world.scale.set(zoom);
    this.grid.draw(camera);
    this.drawFolderScreen(camera, profile, visibleFolders);

    for (const [depth, layer] of this.folderDepthLayers) {
      layer.visible = depth <= profile.folderMaxDepth;
    }

    let chunksVisible = 0;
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
        if (visible) chunksVisible += 1;
      }
    } else {
      for (const chunk of this.chunks) chunk.container.visible = false;
    }

    this.updateLabels(camera, profile, visibleFolders, visibleFiles);
    this.drawOverlay(camera);
    this.frameCount += 1;
    if (this.frameCount % 600 === 0) this.pruneTextTextureKeys();
    return { chunksVisible };
  }

  getChunkCount(): number {
    return this.chunks.length;
  }

  setSelection(id: string | null): void {
    this.selectionId = id;
  }

  setHover(id: string | null): void {
    this.hoverId = id;
  }

  redrawOverlay(camera: Camera): void {
    this.drawOverlay(camera);
  }

  destroy(): void {
    this.clearScene();
    this.folderLabels.destroy();
    this.folderMeta.destroy();
    this.fileLabels.destroy();
    this.fileMeta.destroy();
    this.grid.destroy();
    this.folderScreen.destroy();
    this.overlay.destroy();
    this.labelLayer.destroy({ children: true });
    this.world.destroy({ children: true });
  }

  private clearScene(): void {
    this.clearFolders();
    this.clearFiles();
    this.dataset = null;
  }

  private clearFolders(): void {
    for (const container of this.folderDepthLayers.values()) {
      container.removeChildren().forEach((child) => child.destroy({ children: true }));
      container.destroy();
    }
    this.folderDepthLayers.clear();
    this.folderLayer.removeChildren();
  }

  private clearFiles(): void {
    this.fileLayer.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.chunks = [];
    this.chunkByKey.clear();
  }

  private buildFolders(folders: readonly FolderBox[]): void {
    const graphicsByDepth = new Map<number, Graphics>();
    const containerByDepth = new Map<number, Container>();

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

      const accent = folderAccent(folder.id);
      graphics.rect(folder.x, folder.y, folder.width, folder.height).fill({
        color: accent,
        alpha: FOLDER_FILL_ALPHA,
      });
      graphics.rect(folder.x, folder.y, folder.width, folder.height).stroke({
        width: 1.5,
        color: accent,
        alpha: 0.3,
      });
      if (folder.headerHeight > 0) {
        graphics
          .rect(folder.x, folder.y, folder.width, folder.headerHeight)
          .fill({ color: accent, alpha: FOLDER_HEADER_ALPHA });
        graphics
          .rect(folder.x, folder.y, folder.width, folder.headerHeight)
          .stroke({ width: 1, color: accent, alpha: 0.35 });
      }
    }

    const sortedDepths = [...containerByDepth.keys()].sort((a, b) => a - b);
    for (const depth of sortedDepths) {
      const container = containerByDepth.get(depth);
      if (container) this.folderLayer.addChild(container);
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
    const byKind = new Map<FileKind, FileBox[]>();
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const file of chunkFiles) {
      const kind = this.datasetFileKind(file.id);
      const bucket = byKind.get(kind);
      if (bucket) bucket.push(file);
      else byKind.set(kind, [file]);
      minX = Math.min(minX, file.x);
      minY = Math.min(minY, file.y);
      maxX = Math.max(maxX, file.x + file.width);
      maxY = Math.max(maxY, file.y + file.height);
    }

    for (const [kind, kindFiles] of byKind) {
      for (const file of kindFiles) {
        graphics.rect(file.x, file.y, file.width, file.height);
      }
      graphics.fill({ color: FILE_COLORS[kind], alpha: FILE_ALPHA });
    }

    const container = new Container();
    container.addChild(graphics);
    container.visible = false;
    this.fileLayer.addChild(container);

    return {
      key,
      container,
      bounds: {
        x: Number.isFinite(minX) ? minX : 0,
        y: Number.isFinite(minY) ? minY : 0,
        width: Math.max(0, maxX - minX),
        height: Math.max(0, maxY - minY),
      },
      fileCount: chunkFiles.length,
    };
  }

  private datasetFileKind(id: string): FileKind {
    const node = this.dataset?.byId.get(id);
    return node && node.type === "file" ? node.kind : "other";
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
    this.labelRects.length = 0;

    for (const folder of visibleFolders) {
      if (folder.isRoot || folder.depth > profile.folderLabelMaxDepth) continue;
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
      const label = fitLabel(node.name, maxWidth, "folder");
      const labelWidth = Math.min(maxWidth, label.length * 6.6 + 2);
      if (
        !this.claimLabelRect({
          x: screenX + 8,
          y: screenY + 7,
          width: labelWidth,
          height: 14,
        })
      ) {
        continue;
      }
      this.folderLabels.place(label, screenX + 8, screenY + 7);

      const showMeta =
        (profile.level === "far" && folder.depth === 1 && screenHeight > 46) ||
        (profile.level === "near" && screenWidth > 120 && screenHeight > 62);
      if (showMeta) {
        const meta = folderMetaLabel(node);
        const metaLabel = fitLabel(meta, maxWidth, "meta");
        const metaWidth = Math.min(maxWidth, metaLabel.length * 5.6 + 2);
        if (
          this.claimLabelRect({
            x: screenX + 8,
            y: screenY + 23,
            width: metaWidth,
            height: 12,
          })
        ) {
          this.folderMeta.place(metaLabel, screenX + 8, screenY + 23);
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
        const label = fitLabel(node.name, maxWidth, "file");
        if (
          !this.claimLabelRect({
            x: screenX + 7,
            y: screenY + 6,
            width: Math.min(maxWidth, label.length * 6.1 + 2),
            height: 13,
          })
        ) {
          continue;
        }
        this.fileLabels.place(label, screenX + 7, screenY + 6);
        if (screenHeight > 46) {
          const meta = node.extension + " · " + formatBytes(node.size);
          const metaLabel = fitLabel(meta, maxWidth, "meta");
          if (
            this.claimLabelRect({
              x: screenX + 7,
              y: screenY + 21,
              width: Math.min(maxWidth, metaLabel.length * 5.4 + 2),
              height: 11,
            })
          ) {
            this.fileMeta.place(metaLabel, screenX + 7, screenY + 21);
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
    for (const occupied of this.labelRects) {
      if (
        rect.x < occupied.x + occupied.width + 2 &&
        rect.x + rect.width + 2 > occupied.x &&
        rect.y < occupied.y + occupied.height + 2 &&
        rect.y + rect.height + 2 > occupied.y
      ) {
        return false;
      }
    }
    this.labelRects.push(rect);
    return true;
  }

  private drawFolderScreen(
    camera: Camera,
    profile: LodProfile,
    visibleFolders: readonly FolderBox[],
  ): void {
    const graphics = this.folderScreen;
    graphics.clear();
    const far = profile.level === "far";

    for (const folder of visibleFolders) {
      if (folder.isRoot) continue;
      const screen = this.projectBox(folder, camera);
      if (!this.isOnScreen(screen, camera)) continue;
      if (screen.width < 2 || screen.height < 2) continue;

      const accent = folderAccent(folder.id);
      const depthScale = folder.depth <= 1 ? 1 : folder.depth === 2 ? 0.82 : 0.64;
      if (far) {
        graphics.rect(screen.x, screen.y, screen.width, screen.height).fill({
          color: accent,
          alpha: 0.06 * depthScale,
        });
      }
      graphics.rect(screen.x + 0.5, screen.y + 0.5, screen.width - 1, screen.height - 1).stroke({
        width: 1,
        color: accent,
        alpha: (far ? 0.6 : profile.level === "mid" ? 0.3 : 0.2) * depthScale,
      });
    }
  }

  private drawOverlay(camera: Camera): void {
    const graphics = this.overlay;
    graphics.clear();

    if (this.hoverId && this.hoverId !== this.selectionId) {
      const box = this.boxes.get(this.hoverId);
      if (box) {
        const screen = this.projectBox(box, camera);
        if (this.isOnScreen(screen, camera)) {
          graphics.roundRect(screen.x, screen.y, screen.width, screen.height, 3).stroke({
            width: 1,
            color: 0x9fb4cf,
            alpha: 0.65,
          });
        }
      }
    }

    if (this.selectionId) {
      const box = this.boxes.get(this.selectionId);
      if (box) {
        const screen = this.projectBox(box, camera);
        if (this.isOnScreen(screen, camera)) {
          graphics
            .roundRect(screen.x - 2, screen.y - 2, screen.width + 4, screen.height + 4, 4)
            .stroke({ width: 1.5, color: ACCENT, alpha: 0.95 });
          graphics
            .roundRect(screen.x - 4, screen.y - 4, screen.width + 8, screen.height + 8, 5)
            .stroke({ width: 1, color: 0x111823, alpha: 0.8 });
        }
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

function folderMetaLabel(folder: FolderNode): string {
  return (
    folder.stats.files.toLocaleString("fr-FR") +
    " " +
    plural(folder.stats.files, "fichier") +
    " · " +
    formatBytes(folder.stats.totalBytes)
  );
}

function chunkKey(file: FileBox): string {
  return Math.floor(file.x / CHUNK_SIZE) + ":" + Math.floor(file.y / CHUNK_SIZE);
}
