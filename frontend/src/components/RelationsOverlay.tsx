import { useCallback, useEffect, useRef, type ReactNode } from "react";
import type { CameraState, RelationEdge, RelationsGraph } from "../types";
import type { LayoutResult } from "../types/layout";
import type { MapEngine } from "../canvas/engine/MapEngine";
import {
  RELATION_COLORS,
  neighborhoodDirections,
  relationEdgeKey,
  relationEdgeVisible,
  type RelationDirection,
  type RelationFilters,
} from "../features/relations/model";
import styles from "./RelationsOverlay.module.css";

export interface RelationsOverlayProps {
  readonly engine: MapEngine | null;
  readonly layout: LayoutResult | null;
  readonly overview: RelationsGraph | null;
  readonly neighborhood: RelationsGraph | null;
  readonly focusId: string | null;
  readonly filters: RelationFilters;
}

const HIGHLIGHT_LIMIT = 180;
const DIRECTION_COLORS: Readonly<Record<RelationDirection, string>> = {
  out: "#5aa9f0",
  in: "#59b98a",
  indirect: "#8aa4bf",
};

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  if (value.length !== 6) return hex;
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
}

export function RelationsOverlay(props: RelationsOverlayProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const cameraRef = useRef<CameraState | null>(null);
  const timeRef = useRef(0);
  const reducedRef = useRef(false);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const current = propsRef.current;
    const camera = cameraRef.current ?? current.engine?.getSnapshot()?.camera ?? null;
    if (!camera || !current.layout) return;
    const layout = current.layout;
    const toScreen = (id: string): { x: number; y: number } | null => {
      const box = layout.boxes.get(id);
      if (!box) return null;
      return {
        x: (box.x + box.width / 2 - camera.x) * camera.zoom + camera.viewportWidth / 2,
        y: (box.y + box.height / 2 - camera.y) * camera.zoom + camera.viewportHeight / 2,
      };
    };
    const outside = (a: { x: number; y: number }, b: { x: number; y: number }): boolean => {
      const margin = 80;
      if (Math.max(a.x, b.x) < -margin || Math.min(a.x, b.x) > width + margin) return true;
      if (Math.max(a.y, b.y) < -margin || Math.min(a.y, b.y) > height + margin) return true;
      return false;
    };

    const drawEdge = (
      edge: RelationEdge,
      color: string,
      alpha: number,
      highlighted: boolean,
      direction: RelationDirection | null,
    ): void => {
      const from = toScreen(edge.from);
      const to = toScreen(edge.to);
      if (!from || !to || outside(from, to)) return;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 6) return;
      const bend = Math.min(46, distance * 0.16) * (edge.from < edge.to ? 1 : -1);
      const normalX = -dy / distance;
      const normalY = dx / distance;
      const controlX = (from.x + to.x) / 2 + normalX * bend;
      const controlY = (from.y + to.y) / 2 + normalY * bend;
      const weight = 1 + Math.min(3, Math.log2(1 + edge.count));
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(controlX, controlY, to.x, to.y);
      context.strokeStyle = withAlpha(color, alpha);
      context.lineWidth = highlighted ? weight + 0.8 : weight;
      context.setLineDash(
        highlighted
          ? []
          : edge.certainty === "certain"
            ? []
            : edge.certainty === "probable"
              ? [6, 5]
              : [2, 5],
      );
      context.lineDashOffset = 0;
      context.stroke();

      const angle = Math.atan2(to.y - controlY, to.x - controlX);
      const size = highlighted ? 7 : 5.5;
      context.setLineDash([]);
      context.beginPath();
      context.moveTo(to.x, to.y);
      context.lineTo(
        to.x - Math.cos(angle - 0.42) * size,
        to.y - Math.sin(angle - 0.42) * size,
      );
      context.moveTo(to.x, to.y);
      context.lineTo(
        to.x - Math.cos(angle + 0.42) * size,
        to.y - Math.sin(angle + 0.42) * size,
      );
      context.strokeStyle = withAlpha(color, highlighted ? Math.min(1, alpha + 0.1) : alpha);
      context.lineWidth = highlighted ? 1.7 : 1.2;
      context.stroke();
      if (highlighted && direction) {
        context.setLineDash([]);
      }
    };

    const overviewEdges = current.overview?.edges ?? [];
    const focus = current.focusId;
    const focusNode = focus
      ? current.neighborhood?.nodes.find((node) => node.id === focus) ??
        current.overview?.nodes.find((node) => node.id === focus)
      : undefined;
    const focusFolder = focusNode?.folderId ?? null;
    const folderGraph = current.overview?.granularity === "folder";
    for (const edge of overviewEdges) {
      if (!relationEdgeVisible(edge, current.filters)) continue;
      let direction: RelationDirection | null = null;
      if (focus && edge.from === focus) direction = "out";
      else if (focus && edge.to === focus) direction = "in";
      else if (folderGraph && focusFolder) {
        if (edge.from === focusFolder) direction = "out";
        else if (edge.to === focusFolder) direction = "in";
      }
      if (direction === "out") {
        drawEdge(edge, DIRECTION_COLORS.out, 0.9, true, direction);
      } else if (direction === "in") {
        drawEdge(edge, DIRECTION_COLORS.in, 0.9, true, direction);
      } else if (focus) {
        drawEdge(edge, RELATION_COLORS[edge.kind] ?? RELATION_COLORS.dependency, 0.16, false, null);
      } else {
        drawEdge(edge, RELATION_COLORS[edge.kind] ?? RELATION_COLORS.dependency, 0.34, false, null);
      }
    }

    const neighborhood = current.neighborhood;
    if (neighborhood) {
      const directions = neighborhoodDirections(neighborhood);
      const animated = reducedRef.current ? 0 : timeRef.current / 34;
      let highlighted = 0;
      for (const edge of neighborhood.edges) {
        if (!relationEdgeVisible(edge, current.filters)) continue;
        const direction = directions.get(relationEdgeKey(edge)) ?? "indirect";
        if (highlighted >= HIGHLIGHT_LIMIT) break;
        highlighted += 1;
        if (!reducedRef.current) {
          const from = toScreen(edge.from);
          const to = toScreen(edge.to);
          if (!from || !to || outside(from, to)) continue;
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 6) continue;
          const bend = Math.min(46, distance * 0.16) * (edge.from < edge.to ? 1 : -1);
          const normalX = -dy / distance;
          const normalY = dx / distance;
          const controlX = (from.x + to.x) / 2 + normalX * bend;
          const controlY = (from.y + to.y) / 2 + normalY * bend;
          context.beginPath();
          context.moveTo(from.x, from.y);
          context.quadraticCurveTo(controlX, controlY, to.x, to.y);
          context.strokeStyle = withAlpha(DIRECTION_COLORS[direction], 0.88);
          context.lineWidth = 1.8 + Math.min(2, Math.log2(1 + edge.count));
          context.setLineDash(direction === "indirect" ? [3, 7] : [10, 6]);
          context.lineDashOffset = -animated;
          context.stroke();
          context.setLineDash([]);
          const angle = Math.atan2(to.y - controlY, to.x - controlX);
          const size = 7;
          context.beginPath();
          context.moveTo(to.x, to.y);
          context.lineTo(to.x - Math.cos(angle - 0.42) * size, to.y - Math.sin(angle - 0.42) * size);
          context.moveTo(to.x, to.y);
          context.lineTo(to.x - Math.cos(angle + 0.42) * size, to.y - Math.sin(angle + 0.42) * size);
          context.strokeStyle = withAlpha(DIRECTION_COLORS[direction], 0.95);
          context.lineWidth = 1.7;
          context.stroke();
        } else {
          drawEdge(
            edge,
            DIRECTION_COLORS[direction],
            direction === "indirect" ? 0.55 : 0.9,
            true,
            direction,
          );
        }
      }
    }
  }, []);

  useEffect(() => {
    draw();
  }, [draw, props.overview, props.neighborhood, props.focusId, props.filters, props.layout]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedRef.current = media.matches;
    const update = (): void => {
      reducedRef.current = media.matches;
      draw();
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [draw]);

  useEffect(() => {
    const engine = props.engine;
    if (!engine) return;
    return engine.onFrame((frame) => {
      cameraRef.current = frame.camera;
      draw();
    });
  }, [props.engine, draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(host);
    return () => observer.disconnect();
  }, [draw]);

  useEffect(() => {
    if (!props.focusId) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frameHandle = 0;
    let last = 0;
    const loop = (now: number): void => {
      frameHandle = window.requestAnimationFrame(loop);
      if (now - last < 32) return;
      last = now;
      timeRef.current = now;
      draw();
    };
    frameHandle = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(frameHandle);
  }, [props.focusId, props.neighborhood, draw]);

  return (
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      aria-hidden="true"
      data-testid="relations-canvas"
    />
  );
}
