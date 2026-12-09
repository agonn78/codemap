import { useEffect, useRef, type ReactNode } from "react";
import type {
  CodeMapDataset,
  MapSelection,
  MapSnapshot,
} from "../types";
import type { LayoutResult } from "../types/layout";
import { MapEngine, type DatasetLoadOptions } from "../canvas/engine/MapEngine";
import styles from "./MapCanvas.module.css";

export interface MapCanvasProps {
  readonly dataset: CodeMapDataset | null;
  readonly loadOptions: DatasetLoadOptions;
  readonly ready: boolean;
  readonly error: string | null;
  readonly onSnapshot: (snapshot: MapSnapshot) => void;
  readonly onSelection: (selection: MapSelection | null) => void;
  readonly onLayout: (layout: LayoutResult, dataset: CodeMapDataset) => void;
  readonly onLayoutStatus: (busy: boolean) => void;
  readonly onActivate: (selection: MapSelection, target: { x: number; y: number; zoom: number }) => void;
  readonly onAutoFocus?: (fileId: string | null) => void;
  readonly onError: (message: string) => void;
  readonly onEngineReady: (engine: MapEngine | null) => void;
}

export function MapCanvas(props: MapCanvasProps): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const callbacksRef = useRef(props);
  callbacksRef.current = props;
  const datasetRef = useRef(props.dataset);
  datasetRef.current = props.dataset;
  const loadOptionsRef = useRef(props.loadOptions);
  loadOptionsRef.current = props.loadOptions;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const rendererParam = new URLSearchParams(window.location.search).get("renderer");
    const instancedFiles = rendererParam !== "graphics";
    const engine = new MapEngine(host, {
      onSnapshot: (snapshot) => callbacksRef.current.onSnapshot(snapshot),
      onSelection: (selection) => callbacksRef.current.onSelection(selection),
      onLayout: (layout, dataset) => callbacksRef.current.onLayout(layout, dataset),
      onLayoutStatus: (busy) => callbacksRef.current.onLayoutStatus(busy),
      onActivate: (selection, target) => callbacksRef.current.onActivate(selection, target),
      onAutoFocus: (fileId) => callbacksRef.current.onAutoFocus?.(fileId),
      onError: (message) => callbacksRef.current.onError(message),
    }, { instancedFiles });
    engineRef.current = engine;
    if (import.meta.env.DEV) {
      (window as Window & { __codemap?: MapEngine }).__codemap = engine;
    }
    callbacksRef.current.onEngineReady(engine);
    if (datasetRef.current) engine.loadDataset(datasetRef.current, loadOptionsRef.current);
    void engine.mount();

    return () => {
      callbacksRef.current.onEngineReady(null);
      engineRef.current = null;
      if (import.meta.env.DEV) {
        delete (window as Window & { __codemap?: MapEngine }).__codemap;
      }
      engine.destroy();
    };
  }, []);

  useEffect(() => {
    if (props.dataset) engineRef.current?.loadDataset(props.dataset, props.loadOptions);
  }, [props.dataset, props.loadOptions]);

  return (
    <div className={styles.host} ref={hostRef}>
      {!props.ready && !props.error ? (
        <div className={styles.loading}>
          <span className={styles.spinner} aria-hidden="true" />
          <div>
            <strong>Construction de la carte</strong>
            <span>Placement déterministe des éléments…</span>
          </div>
        </div>
      ) : null}
      {props.error ? (
        <div className={styles.error}>
          <strong>Le moteur graphique n'a pas pu démarrer</strong>
          <span>{props.error}</span>
        </div>
      ) : null}
    </div>
  );
}
