import { useEffect, useRef, type ReactNode } from "react";
import type { CodeMapDataset, MapSelection } from "../types";
import type { MapEngine } from "../canvas/engine/MapEngine";
import {
  CodeOverlayController,
  selectionId,
} from "../canvas/code/codeOverlayController";
import styles from "./CodeOverlay.module.css";
import "./codeTheme.css";

export interface CodeOverlayProps {
  readonly engine: MapEngine | null;
  readonly dataset: CodeMapDataset | null;
  readonly selection: MapSelection | null;
  readonly activatedId: string | null;
  readonly readingLine: number | null;
  readonly panelOpen: boolean;
  readonly onCloseReading: () => void;
}

/**
 * React mount point for the imperative code layer. React only reacts to
 * dataset/selection changes; camera synchronisation stays outside React.
 */
export function CodeOverlay(props: CodeOverlayProps): ReactNode {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<CodeOverlayController | null>(null);
  const dataset = props.dataset;
  const identity = dataset
    ? [dataset.source ?? "", dataset.projectId ?? "", dataset.rootId, dataset.seed ?? ""].join("|")
    : "";

  useEffect(() => {
    const root = rootRef.current;
    const engine = props.engine;
    if (!root || !engine || !dataset) return;
    const controller = new CodeOverlayController({
      root,
      engine,
      dataset,
      selectedId: selectionId(props.selection),
      activatedId: props.activatedId,
      onCloseReading: props.onCloseReading,
    });
    controllerRef.current = controller;
    controller.start();
    if (import.meta.env.DEV) {
      (window as Window & { __codemapOverlay?: CodeOverlayController }).__codemapOverlay =
        controller;
    }
    return () => {
      controller.destroy();
      controllerRef.current = null;
      if (import.meta.env.DEV) {
        delete (window as Window & { __codemapOverlay?: CodeOverlayController })
          .__codemapOverlay;
      }
    };
  }, [props.engine, identity]);

  useEffect(() => {
    if (dataset) controllerRef.current?.setDataset(dataset);
  }, [dataset]);

  useEffect(() => {
    controllerRef.current?.setSelected(selectionId(props.selection));
  }, [props.selection]);

  useEffect(() => {
    const inset =
      props.panelOpen && window.innerWidth <= 1080
        ? Math.min(400, Math.round(window.innerWidth * 0.94))
        : 0;
    controllerRef.current?.setInsetRight(inset);
  }, [props.panelOpen, props.engine, props.dataset]);

  useEffect(() => {
    controllerRef.current?.setActivated(props.activatedId);
  }, [props.activatedId]);

  useEffect(() => {
    if (props.readingLine) controllerRef.current?.revealLine(props.readingLine);
  }, [props.readingLine, props.selection]);

  return (
    <div
      ref={rootRef}
      className={styles.root}
      data-testid="code-overlay"
    />
  );
}