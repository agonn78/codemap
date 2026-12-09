import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { LayoutResult } from "../types/layout";
import type { Rect } from "../types";
import { MapSnapshotStore, useMapSnapshot } from "../canvas/engine/snapshotStore";
import { CloseIcon } from "./icons";
import { folderAccent } from "../canvas/renderer/theme";
import styles from "./Minimap.module.css";

export interface MinimapProps {
  readonly layout: LayoutResult | null;
  readonly snapshotStore: MapSnapshotStore;
  readonly onNavigate: (worldX: number, worldY: number) => void;
  readonly onHide: () => void;
}

const WIDTH = 228;
const HEIGHT = 126;
const PAD = 6;

interface Mapping {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

function mappingFor(bounds: Rect): Mapping {
  const scale = Math.min(
    (WIDTH - PAD * 2) / Math.max(1, bounds.width),
    (HEIGHT - PAD * 2) / Math.max(1, bounds.height),
  );
  return {
    scale,
    offsetX: (WIDTH - bounds.width * scale) / 2,
    offsetY: (HEIGHT - bounds.height * scale) / 2,
  };
}

function toCanvas(bounds: Rect, mapping: Mapping, x: number, y: number): { x: number; y: number } {
  return {
    x: mapping.offsetX + (x - bounds.x) * mapping.scale,
    y: mapping.offsetY + (y - bounds.y) * mapping.scale,
  };
}

export function Minimap(props: MinimapProps): ReactNode {
  const snapshot = useMapSnapshot(props.snapshotStore);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const mappingRef = useRef<Mapping | null>(null);
  const boundsRef = useRef<Rect | null>(null);
  const navigateRef = useRef(props.onNavigate);
  navigateRef.current = props.onNavigate;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== WIDTH * pixelRatio || canvas.height !== HEIGHT * pixelRatio) {
      canvas.width = WIDTH * pixelRatio;
      canvas.height = HEIGHT * pixelRatio;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#090c11";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const layout = props.layout;
    if (!layout) return;
    const bounds = layout.bounds;
    const mapping = mappingFor(bounds);
    mappingRef.current = mapping;
    boundsRef.current = bounds;

    const visibleFolders = layout.folders.filter((folder) => !folder.isRoot && folder.depth <= 2);
    for (const folder of visibleFolders) {
      const point = toCanvas(bounds, mapping, folder.x, folder.y);
      const width = Math.max(1, folder.width * mapping.scale);
      const height = Math.max(1, folder.height * mapping.scale);
      const color = folderAccent(folder.id);
      const rgb = ((color >> 16) & 255) + "," + ((color >> 8) & 255) + "," + (color & 255);
      ctx.fillStyle = "rgba(" + rgb + (folder.depth === 1 ? ",0.16)" : ",0.055)");
      ctx.fillRect(point.x, point.y, width, height);
      if (folder.depth === 1) {
        ctx.strokeStyle = "rgba(" + rgb + ",0.7)";
        ctx.lineWidth = 1;
        ctx.strokeRect(point.x + 0.5, point.y + 0.5, width - 1, height - 1);
      } else {
        ctx.strokeStyle = "rgba(" + rgb + ",0.18)";
        ctx.lineWidth = 0.6;
        ctx.strokeRect(point.x + 0.3, point.y + 0.3, width - 0.6, height - 0.6);
      }
    }

    const viewport = snapshot?.viewportWorld;
    if (viewport) {
      const point = toCanvas(bounds, mapping, viewport.x, viewport.y);
      const width = Math.max(2, viewport.width * mapping.scale);
      const height = Math.max(2, viewport.height * mapping.scale);
      ctx.fillStyle = "rgba(138, 180, 255, 0.10)";
      ctx.strokeStyle = "rgba(138, 180, 255, 0.95)";
      ctx.lineWidth = 1;
      ctx.fillRect(point.x, point.y, width, height);
      ctx.strokeRect(point.x + 0.5, point.y + 0.5, width - 1, height - 1);
    }
  }, [props.layout, snapshot]);

  const navigateByKeyboard = (dx: number, dy: number): void => {
    const bounds = boundsRef.current;
    if (!bounds) return;
    const viewport = snapshot?.viewportWorld;
    const centerX = viewport ? viewport.x + viewport.width / 2 : bounds.x + bounds.width / 2;
    const centerY = viewport ? viewport.y + viewport.height / 2 : bounds.y + bounds.height / 2;
    const stepX = (viewport?.width ?? bounds.width * 0.3) * 0.5;
    const stepY = (viewport?.height ?? bounds.height * 0.3) * 0.5;
    const x = Math.min(bounds.x + bounds.width, Math.max(bounds.x, centerX + dx * stepX));
    const y = Math.min(bounds.y + bounds.height, Math.max(bounds.y, centerY + dy * stepY));
    navigateRef.current(x, y);
  };

  const navigateFromEvent = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const mapping = mappingRef.current;
    const bounds = boundsRef.current;
    if (!mapping || !bounds) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const worldX = bounds.x + (x - mapping.offsetX) / mapping.scale;
    const worldY = bounds.y + (y - mapping.offsetY) / mapping.scale;
    navigateRef.current(worldX, worldY);
  };

  return (
    <div className={styles.wrap} data-codemap-blur="true">
      <div className={styles.head}>
        <span>Vue d'ensemble</span>
        <div className={styles.headRight}>
          <span className={styles.ratio}>
            {snapshot ? Math.round(snapshot.camera.zoom * 100) + " %" : "—"}
          </span>
          <button
            type="button"
            className={styles.hide}
            onClick={props.onHide}
            title="Masquer la mini-carte (M)"
            aria-label="Masquer la mini-carte"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        style={{ width: WIDTH, height: HEIGHT }}
        role="application"
        tabIndex={0}
        data-codemap-keyboard="true"
        aria-label="Mini-carte du projet. Flèches pour déplacer la vue, Début pour centrer."
        onKeyDown={(event) => {
          const step =
            event.key === "ArrowLeft"
              ? [-1, 0]
              : event.key === "ArrowRight"
                ? [1, 0]
                : event.key === "ArrowUp"
                  ? [0, -1]
                  : event.key === "ArrowDown"
                    ? [0, 1]
                    : null;
          if (step) {
            event.preventDefault();
            event.stopPropagation();
            navigateByKeyboard(step[0] ?? 0, step[1] ?? 0);
          } else if (event.key === "Home") {
            event.preventDefault();
            event.stopPropagation();
            navigateByKeyboard(0, 0);
          }
        }}
        onPointerDown={(event) => {
          draggingRef.current = true;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic pointers cannot be captured; navigation still works.
          }
          navigateFromEvent(event);
        }}
        onPointerMove={(event) => {
          if (draggingRef.current) navigateFromEvent(event);
        }}
        onPointerUp={(event) => {
          draggingRef.current = false;
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            // See pointerdown: capture may not exist.
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      />
    </div>
  );
}