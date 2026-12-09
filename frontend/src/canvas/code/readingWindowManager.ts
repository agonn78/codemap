import type { CodeMapDataset, FileNode } from "../../types";
import { demoCodeFor } from "../../features/demo/demoCode";
import { fetchFileContent } from "../../services/api";
import { ReadingSurface } from "./readingSurface";
import { clampReadingRect, type ResizeRect } from "./readingResize";
import {
  clearReadingSize,
  loadReadingScrim,
  loadReadingSize,
  saveReadingScrim,
  saveReadingSize,
  type ReadingSize,
} from "./readingPreferences";
import styles from "../../components/CodeOverlay.module.css";

const CHUNK_BYTES = 256 * 1024;
const MAX_READ_BYTES = 4 * 1024 * 1024;
const MAX_VISIBLE = 4;
const MAX_OPEN = 8;
const STORAGE_PREFIX = "codemap.readingWindows.";

const css = (name: string): string =>
  (styles as Record<string, string | undefined>)[name] ?? "";

export interface ReadingWindowSummary {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly minimized: boolean;
  readonly active: boolean;
}

export interface ReadingWindowManagerOptions {
  readonly root: HTMLElement;
  readonly dataset: CodeMapDataset;
  readonly onWindowsChange: (windows: readonly ReadingWindowSummary[]) => void;
  readonly onCloseReading?: () => void;
  readonly readingScrimOpacity?: number;
  readonly multiWindow?: boolean;
  readonly onCompare?: (id: string) => void;
}

interface SavedWindow {
  readonly fileId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly minimized: boolean;
}

interface ReadingWindowRecord {
  readonly id: string;
  readonly node: FileNode;
  readonly surface: ReadingSurface;
  rect: ResizeRect;
  nextOffset: number | null;
  loadingMore: boolean;
  loadedBytes: number;
  token: number;
  minimized: boolean;
  /** Auto-focus windows are closed on zoom-out and never persisted. */
  ephemeral: boolean;
}

function windowKey(projectId: string | null | undefined): string | null {
  return projectId ? STORAGE_PREFIX + projectId : null;
}

export class ReadingWindowManager {
  private readonly records: ReadingWindowRecord[] = [];
  private preferredSize: ReadingSize | null = loadReadingSize();
  private activeId: string | null = null;
  private autoActiveId: string | null = null;
  private readonly autoOpened = new Set<string>();
  private focusCounter = 20;
  private disposed = false;
  private backdrop: HTMLDivElement | null = null;
  private scrimOpacity: number;
  private saveTimer: number | null = null;
  private readonly onResize = (): void => this.reflow();
  private multiWindow: boolean;

  constructor(private options: ReadingWindowManagerOptions) {
    this.scrimOpacity = options.readingScrimOpacity ?? loadReadingScrim();
    this.multiWindow = options.multiWindow !== false;
    window.addEventListener("resize", this.onResize);
    this.restoreSession();
  }

  setMultiWindow(enabled: boolean): void {
    if (this.multiWindow === enabled) return;
    this.multiWindow = enabled;
    if (!enabled) {
      const keep =
        this.records.find((record) => record.id === this.activeId) ??
        this.records.find((record) => !record.minimized) ??
        this.records[0];
      for (const record of [...this.records]) {
        if (record !== keep) this.closeWindow(record.id, false);
      }
      if (keep?.minimized) this.restoreWindow(keep.id);
    }
    this.refreshCompareAvailability();
    this.emit();
  }

  setDataset(dataset: CodeMapDataset): void {
    this.options = { ...this.options, dataset };
    for (const record of [...this.records]) {
      if (!dataset.byId.has(record.id)) this.closeWindow(record.id, false);
    }
    this.emit();
  }

  setSelected(_id: string | null): void {
    // Selection is handled by the main map; windows keep their own focus.
  }

  setActivated(id: string | null): void {
    if (!id) return;
    const node = this.options.dataset.byId.get(id);
    if (!node || node.type !== "file") return;
    this.autoOpened.delete(id);
    if (this.autoActiveId === id) this.autoActiveId = null;
    this.activate(node, false);
  }

  /**
   * Ephemeral window driven by the zoom auto-focus. Zooming out closes only
   * windows that auto-focus opened; manually opened windows are preserved.
   */
  setAutoActivated(id: string | null): void {
    if (this.autoActiveId === id) return;
    const previous = this.autoActiveId;
    this.autoActiveId = id;
    if (previous && previous !== id && this.autoOpened.delete(previous)) {
      this.closeWindow(previous, false);
    }
    if (!id) return;
    const node = this.options.dataset.byId.get(id);
    if (!node || node.type !== "file") {
      this.autoActiveId = null;
      return;
    }
    const existed = this.records.some((record) => record.id === id);
    this.activate(node, !existed);
    if (!existed) this.autoOpened.add(id);
  }

  private activate(node: FileNode, ephemeral: boolean): void {
    if (!this.multiWindow) {
      const current = this.records.find((record) => record.id === node.id);
      if (!current) {
        for (const record of [...this.records]) this.closeWindow(record.id, false);
      }
    }
    const existing = this.records.find((record) => record.id === node.id);
    if (existing) {
      if (!ephemeral) existing.ephemeral = false;
      if (existing.minimized) this.restoreWindow(node.id);
      else this.focusWindow(node.id);
      return;
    }
    if (this.records.length >= MAX_OPEN) {
      const victim = this.records.find((record) => record.minimized) ?? this.records[0];
      if (victim) this.closeWindow(victim.id, false);
    }
    this.openWindow(node, undefined, ephemeral);
  }

  revealLine(fileId: string, line: number): void {
    const record = this.records.find((candidate) => candidate.id === fileId);
    record?.surface.revealLine(line);
  }

  get activeFileId(): string | null {
    return this.records.find((record) => record.id === this.activeId)?.id ?? null;
  }

  get windowCount(): number {
    return this.records.length;
  }

  get mountedViewCount(): number {
    return this.records.filter((record) => record.surface.isMounted).length;
  }

  closeActiveWindow(): void {
    if (this.activeId) this.closeWindow(this.activeId);
  }

  setReadingScrim(value: number): void {
    this.scrimOpacity = Math.min(0.8, Math.max(0, value));
    saveReadingScrim(this.scrimOpacity);
    if (this.backdrop) {
      this.backdrop.style.backgroundColor = `rgba(4, 8, 14, ${this.scrimOpacity})`;
    }
  }

  focusWindow(id: string): void {
    const record = this.records.find((candidate) => candidate.id === id);
    if (!record) return;
    if (record.minimized) this.restoreWindow(id);
    this.activeId = id;
    this.focusCounter += 1;
    record.surface.element.style.zIndex = String(this.focusCounter);
    for (const item of this.records) item.surface.setActive(item.id === id);
    this.setBackdrop(true);
    this.emit();
  }

  restoreWindow(id: string): void {
    const record = this.records.find((candidate) => candidate.id === id);
    if (!record) return;
    this.limitVisible(id);
    record.minimized = false;
    record.surface.element.style.display = "flex";
    record.surface.resume();
    this.positionRecord(record);
    this.positionRecord(record);
    this.focusWindow(id);
    this.saveSession();
  }

  minimizeWindow(id: string): void {
    const record = this.records.find((candidate) => candidate.id === id);
    if (!record) return;
    record.minimized = true;
    record.surface.suspend();
    record.surface.element.style.display = "none";
    if (this.activeId === id) {
      const next = this.records.find((candidate) => !candidate.minimized);
      this.activeId = next?.id ?? null;
      if (next) this.focusWindow(next.id);
    }
    this.setBackdrop(this.records.some((candidate) => !candidate.minimized));
    this.saveSession();
    this.emit();
  }

  closeWindow(id: string, notify = true): void {
    this.autoOpened.delete(id);
    if (this.autoActiveId === id) this.autoActiveId = null;
    const index = this.records.findIndex((candidate) => candidate.id === id);
    if (index < 0) return;
    const [record] = this.records.splice(index, 1);
    record?.surface.destroy();
    this.refreshCompareAvailability();
    if (this.activeId === id) {
      const next = this.records.find((candidate) => !candidate.minimized) ?? this.records[0];
      this.activeId = next?.id ?? null;
      if (next && !next.minimized) this.focusWindow(next.id);
    }
    this.setBackdrop(this.records.some((candidate) => !candidate.minimized));
    this.saveSession();
    this.emit();
    if (notify) this.options.onCloseReading?.();
  }

  tileWindows(): void {
    const visible = this.records.filter((record) => !record.minimized);
    if (visible.length === 0) return;
    const width = this.options.root.clientWidth || 1;
    const height = Math.max(240, (this.options.root.clientHeight || 1) - 46);
    const gap = 8;
    const count = visible.length;
    let columns = 1;
    let rows = 1;
    if (count >= 2) {
      columns = 2;
      rows = Math.ceil(count / 2);
    }
    if (count >= 3) {
      columns = count === 3 ? 2 : 2;
      rows = count === 3 ? 2 : Math.ceil(count / 2);
    }
    const cellWidth = Math.max(280, Math.floor((width - gap * (columns + 1)) / columns));
    const cellHeight = Math.max(200, Math.floor((height - gap * (rows + 1)) / rows));
    visible.forEach((record, index) => {
      record.surface.resetExpanded();
      record.rect = {
        x: gap + (index % columns) * (cellWidth + gap),
        y: gap + Math.floor(index / columns) * (cellHeight + gap),
        width: cellWidth,
        height: cellHeight,
      };
      record.minimized = false;
      record.surface.element.style.display = "flex";
      this.positionRecord(record);
      record.surface.setActive(record.id === this.activeId);
    });
    const focusId = visible.some((record) => record.id === this.activeId)
      ? this.activeId
      : visible[0]?.id;
    if (focusId) this.focusWindow(focusId);
    this.saveSession();
  }

  resetLayout(): void {
    for (const record of this.records) {
      if (record.minimized) continue;
      record.surface.resetExpanded();
      record.rect = this.defaultRect(this.records.indexOf(record));
      this.positionRecord(record);
    }
    this.saveSession();
  }

  destroy(): void {
    this.disposed = true;
    window.removeEventListener("resize", this.onResize);
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    for (const record of this.records) record.surface.destroy();
    this.records.length = 0;
    this.backdrop?.remove();
    this.backdrop = null;
  }

  private openWindow(node: FileNode, saved?: SavedWindow, ephemeral = false): void {
    if (this.records.some((record) => record.id === node.id)) return;
    if (!this.multiWindow) {
      for (const record of [...this.records]) this.closeWindow(record.id, false);
    }
    this.limitVisible(node.id);
    const index = this.records.length;
    const surface = new ReadingSurface(
      () => this.closeWindow(node.id),
      () => this.minimizeWindow(node.id),
      () => this.positionRecord(record),
      (rect) => {
        record.rect = rect;
        this.rememberSize(rect);
        this.saveSession();
      },
      () => {
        record.rect = this.defaultRect(index);
        this.resetPreferredSize();
        this.positionRecord(record);
        this.saveSession();
      },
      () => this.options.onCompare?.(node.id),
    );
    surface.element.style.display = "flex";
    surface.element.dataset.active = "false";
    const record: ReadingWindowRecord = {
      id: node.id,
      node,
      surface,
      rect: saved
        ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height }
        : this.defaultRect(index),
      nextOffset: null,
      loadingMore: false,
      loadedBytes: 0,
      token: 0,
      minimized: false,
      ephemeral,
    };
    this.records.push(record);
    this.options.root.append(surface.element);
    surface.setLoadMoreHandler(() => this.loadMore(record));
    this.refreshCompareAvailability();
    this.setBackdrop(true);
    this.focusWindow(node.id);
    if (saved?.minimized) this.minimizeWindow(node.id);
    else this.positionRecord(record);
    this.loadDocument(record);
  }

  private loadDocument(record: ReadingWindowRecord): void {
    const node = record.node;
    record.loadedBytes = 0;
    record.nextOffset = null;
    if (this.options.dataset.source === "demo") {
      record.surface.setDocument(node, demoCodeFor(node));
      this.updateStatus(record, false);
      if (record.minimized) record.surface.suspend();
      else if (!record.ephemeral) record.surface.focus();
      return;
    }
    record.surface.setLoading(node);
    // Auto-focus windows must not steal the keyboard: the user still needs
    // `-`/PageDown and the map shortcuts to zoom back out. Wheel scrolling and
    // a click inside the editor still work.
    if (!record.minimized && !record.ephemeral) record.surface.focus();
    const token = ++record.token;
    fetchFileContent(node.id, 0, CHUNK_BYTES)
      .then((response) => {
        if (this.disposed || token !== record.token) return;
        if (response.binary) {
          record.surface.setMessage(response.message ?? "Fichier binaire : contenu non affiché.");
          return;
        }
        record.surface.setDocument(node, response.content);
        record.loadedBytes = response.content.length;
        record.nextOffset = response.nextOffset ?? null;
        if (record.loadedBytes >= MAX_READ_BYTES) record.nextOffset = null;
        this.updateStatus(record, response.truncated && record.loadedBytes < MAX_READ_BYTES);
        if (record.minimized) record.surface.suspend();
      })
      .catch((error: unknown) => {
        if (this.disposed || token !== record.token) return;
        record.surface.setMessage(error instanceof Error ? error.message : "Lecture impossible.");
      });
  }

  private loadMore(record: ReadingWindowRecord): void {
    if (record.nextOffset === null || record.loadingMore) return;
    if (record.loadedBytes >= MAX_READ_BYTES) {
      record.nextOffset = null;
      this.updateStatus(record, false);
      return;
    }
    const offset = record.nextOffset;
    record.loadingMore = true;
    record.surface.setLoadingMore(true);
    const token = record.token;
    fetchFileContent(record.node.id, offset, CHUNK_BYTES)
      .then((response) => {
        if (this.disposed || token !== record.token) return;
        if (!response.binary && response.content) {
          record.surface.append(response.content);
          record.loadedBytes += response.content.length;
        }
        record.nextOffset = response.nextOffset ?? null;
        if (record.loadedBytes >= MAX_READ_BYTES) record.nextOffset = null;
        record.loadingMore = false;
        this.updateStatus(record, response.truncated && record.loadedBytes < MAX_READ_BYTES);
      })
      .catch(() => {
        if (this.disposed || token !== record.token) return;
        record.loadingMore = false;
        record.surface.setStatus("Chargement interrompu.", true);
      });
  }

  private updateStatus(record: ReadingWindowRecord, truncated: boolean): void {
    const suffix = truncated
      ? " · aperçu partiel"
      : this.options.dataset.source === "demo"
        ? " · démonstration"
        : " · fichier complet";
    record.surface.setStatus(
      record.surface.lineCount().toLocaleString("fr-FR") + " lignes" + suffix,
      truncated,
    );
  }

  private refreshCompareAvailability(): void {
    const available = this.multiWindow && this.records.length >= 2;
    for (const record of this.records) {
      record.surface.setCompareAvailable(available);
    }
  }

  private limitVisible(keepId: string): void {
    const visible = this.records.filter((record) => !record.minimized);
    if (visible.length < MAX_VISIBLE) return;
    const victim = visible.find((record) => record.id !== keepId);
    if (!victim) return;
    victim.minimized = true;
    victim.surface.suspend();
    victim.surface.element.style.display = "none";
    if (this.activeId === victim.id) this.activeId = keepId;
  }

  private defaultRect(index: number): ResizeRect {
    const width = this.options.root.clientWidth || 800;
    const height = this.options.root.clientHeight || 600;
    const size = this.preferredSize ?? {
      width: Math.min(900, Math.round(width * 0.72)),
      height: Math.min(700, Math.round(height * 0.72)),
    };
    const offset = (index % 5) * 22;
    return clampReadingRect(
      {
        x: Math.max(8, Math.round((width - size.width) / 2) + offset),
        y: Math.max(8, Math.round((height - size.height) / 2) + offset),
        width: size.width,
        height: size.height,
      },
      { width, height },
    );
  }

  private positionRecord(record: ReadingWindowRecord): void {
    const width = this.options.root.clientWidth || 1;
    const height = this.options.root.clientHeight || 1;
    const rect = record.surface.isExpanded
      ? { x: 8, y: 8, width: Math.max(280, width - 16), height: Math.max(200, height - 16) }
      : clampReadingRect(record.rect, { width, height });
    if (!record.surface.isExpanded) record.rect = rect;
    record.surface.element.style.transform =
      `translate3d(${Math.round(rect.x)}px, ${Math.round(rect.y)}px, 0)`;
    record.surface.element.style.width = rect.width + "px";
    record.surface.element.style.height = rect.height + "px";
  }

  private reflow(): void {
    for (const record of this.records) {
      if (!record.minimized) this.positionRecord(record);
    }
  }

  private rememberSize(rect: ResizeRect): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      saveReadingSize({ width: rect.width, height: rect.height });
    }, 200);
  }

  private resetPreferredSize(): void {
    clearReadingSize();
    this.preferredSize = null;
  }

  private ensureBackdrop(): HTMLDivElement {
    if (this.backdrop) return this.backdrop;
    const backdrop = document.createElement("div");
    backdrop.className = css("readingBackdrop");
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.style.backgroundColor = `rgba(4, 8, 14, ${this.scrimOpacity})`;
    this.options.root.append(backdrop);
    this.backdrop = backdrop;
    return backdrop;
  }

  private setBackdrop(visible: boolean): void {
    if (!visible && !this.backdrop) return;
    this.ensureBackdrop().dataset.visible = visible ? "true" : "false";
  }

  private emit(): void {
    const summaries = this.records.map((record) => ({
      id: record.id,
      name: record.node.name,
      path: record.node.path,
      minimized: record.minimized,
      active: record.id === this.activeId,
    }));
    this.options.onWindowsChange(summaries);
  }

  private saveSession(): void {
    if (this.disposed) return;
    const key = windowKey(this.options.dataset.projectId);
    if (!key) return;
    const saved: SavedWindow[] = this.records
      .filter((record) => !record.ephemeral)
      .map((record) => ({
        fileId: record.id,
        x: record.rect.x,
        y: record.rect.y,
        width: record.rect.width,
        height: record.rect.height,
        minimized: record.minimized,
      }));
    try {
      window.localStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // Quota or private mode: session persistence is best effort.
    }
  }

  private restoreSession(): void {
    const key = windowKey(this.options.dataset.projectId);
    if (!key) return;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed.slice(0, MAX_OPEN)) {
        if (!item || typeof item !== "object") continue;
        const saved = item as Partial<SavedWindow>;
        if (typeof saved.fileId !== "string") continue;
        const node = this.options.dataset.byId.get(saved.fileId);
        if (!node || node.type !== "file") continue;
        if (
          typeof saved.x !== "number" ||
          typeof saved.y !== "number" ||
          typeof saved.width !== "number" ||
          typeof saved.height !== "number"
        ) {
          continue;
        }
        this.openWindow(node, {
          fileId: saved.fileId,
          x: saved.x,
          y: saved.y,
          width: saved.width,
          height: saved.height,
          minimized: saved.minimized === true,
        });
      }
    } catch {
      // Ignore corrupted session data.
    }
  }
}

export { MAX_VISIBLE };
