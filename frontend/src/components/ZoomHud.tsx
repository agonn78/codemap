import type { ReactNode } from "react";
import type { MapSnapshot } from "../types";
import { MinusIcon, PlusIcon, TargetIcon } from "./icons";
import styles from "./ZoomHud.module.css";

export interface ZoomHudProps {
  readonly snapshot: MapSnapshot | null;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onRecenter: () => void;
}

export function ZoomHud(props: ZoomHudProps): ReactNode {
  const zoom = props.snapshot?.camera.zoom ?? 1;
  const percent = Math.max(1, Math.round(zoom * 100));
  const lod = props.snapshot?.lodLabel ?? "—";

  return (
    <div className={styles.hud}>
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
      </div>
      <div className={styles.meta}>
        <span className={styles.lod}>{lod}</span>
        <span className={styles.hint}>molette · glisser · double-clic</span>
      </div>
    </div>
  );
}
