import type { ReactNode } from "react";
import { MapSnapshotStore, useMapSnapshot } from "../canvas/engine/snapshotStore";
import { MAX_ZOOM_SPEED, MIN_ZOOM_SPEED } from "../canvas/camera/zoomSpeed";
import { MAX_PAN_SPEED, MIN_PAN_SPEED } from "../canvas/camera/panSpeed";
import { CloseIcon, MinusIcon, PlusIcon, SlidersIcon, TargetIcon } from "./icons";
import type { ScrollMode } from "../canvas/camera/scrollMode";
import styles from "./ZoomHud.module.css";

export interface ZoomHudProps {
  readonly snapshotStore: MapSnapshotStore;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onRecenter: () => void;
  readonly zoomSpeed: number;
  readonly onZoomSpeedChange: (value: number) => void;
  readonly panSpeed: number;
  readonly onPanSpeedChange: (value: number) => void;
  readonly scrollMode: ScrollMode;
  readonly onOpenSettings: () => void;
  readonly onHide: () => void;
}

export function ZoomHud(props: ZoomHudProps): ReactNode {
  const snapshot = useMapSnapshot(props.snapshotStore);
  const zoom = snapshot?.camera.zoom ?? 1;
  const percent = Math.max(1, Math.round(zoom * 100));
  const lod = snapshot?.lodLabel ?? "—";
  const speedPercent = Math.round(props.zoomSpeed * 100);
  const panPercent = Math.round(props.panSpeed * 100);

  return (
    <div className={styles.hud} data-codemap-blur="true">
      <div className={styles.controls}>
        <button type="button" onClick={props.onZoomOut} title="Zoom arrière (−)" aria-label="Zoom arrière">
          <MinusIcon size={14} />
        </button>
        <span className={styles.value}>{percent}%</span>
        <button type="button" onClick={props.onZoomIn} title="Zoom avant (+)" aria-label="Zoom avant">
          <PlusIcon size={14} />
        </button>
        <span className={styles.separator} aria-hidden="true" />
        <button type="button" onClick={props.onRecenter} title="Recentrer la carte (F)" aria-label="Recentrer la carte">
          <TargetIcon size={14} />
        </button>
        <button
          type="button"
          onClick={props.onOpenSettings}
          title="Configuration et fonctionnalités"
          aria-label="Ouvrir les réglages d'interaction"
        >
          <SlidersIcon size={14} />
        </button>
        <button
          type="button"
          onClick={props.onHide}
          title="Masquer le HUD (H)"
          aria-label="Masquer le HUD de zoom"
        >
          <CloseIcon size={13} />
        </button>
      </div>
      <label
        className={styles.speed}
        title="Vitesse du zoom à la molette et au pincement du trackpad"
      >
        <span>Zoom</span>
        <input
          type="range"
          min={Math.round(MIN_ZOOM_SPEED * 100)}
          max={Math.round(MAX_ZOOM_SPEED * 100)}
          step={5}
          value={speedPercent}
          onChange={(event) => props.onZoomSpeedChange(Number(event.target.value) / 100)}
          aria-label="Vitesse du zoom en pourcentage"
        />
        <output className={styles.speedValue}>{speedPercent}%</output>
      </label>
      <label
        className={styles.speed}
        title="Vitesse de déplacement au glisser et aux flèches du clavier"
      >
        <span>Dépl.</span>
        <input
          type="range"
          min={Math.round(MIN_PAN_SPEED * 100)}
          max={Math.round(MAX_PAN_SPEED * 100)}
          step={5}
          value={panPercent}
          onChange={(event) => props.onPanSpeedChange(Number(event.target.value) / 100)}
          aria-label="Vitesse de déplacement en pourcentage"
        />
        <output className={styles.speedValue}>{panPercent}%</output>
      </label>
      <div className={styles.meta}>
        <span className={styles.lod}>{lod}</span>
        <span className={styles.hint}>
          {props.scrollMode === "pan" ? "défiler · pincer · glisser" : "molette · pincer · glisser"}
        </span>
      </div>
    </div>
  );
}