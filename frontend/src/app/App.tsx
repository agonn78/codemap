import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CodeMapDataset, MapSelection, MapSnapshot } from "../types";
import type { LayoutResult } from "../types/layout";
import { TopBar } from "../components/TopBar";
import { MapCanvas } from "../components/MapCanvas";
import { Minimap } from "../components/Minimap";
import { ZoomHud } from "../components/ZoomHud";
import { SidePanel } from "../components/SidePanel";
import { CodeOverlay } from "../components/CodeOverlay";
import { MapNavigation } from "../components/MapNavigation";
import {
  buildBreadcrumb,
  NavigationHistory,
  type NavEntry,
} from "../features/navigation/navigationHistory";
import { ProjectDialog } from "../components/ProjectDialog";
import type { SearchResult } from "../features/search/useSearch";
import { useSearch } from "../features/search/useSearch";
import { useProjectWorkspace } from "../features/project/useProjectWorkspace";
import { MapEngine } from "../canvas/engine/MapEngine";
import { fetchPreferences, savePreferences } from "../services/api";
import { useBackendStatus } from "../hooks/useBackendStatus";
import { formatNumber } from "../utils/format";
import styles from "./App.module.css";

type Preferences = Record<string, unknown>;

interface StoredCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

const requestedDemoFiles = (() => {
  const raw = new URLSearchParams(window.location.search).get("demo");
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
})();
const DEMO_FILE_COUNT = Math.max(1_000, Math.min(500_000, requestedDemoFiles ?? 10_000));

export function App(): ReactNode {
  const workspace = useProjectWorkspace({ demoFiles: DEMO_FILE_COUNT });
  const [layout, setLayout] = useState<LayoutResult | null>(null);
  const [layoutDataset, setLayoutDataset] = useState<CodeMapDataset | null>(null);
  const [snapshot, setSnapshot] = useState<MapSnapshot | null>(null);
  const [selection, setSelection] = useState<MapSelection | null>(null);
  const [revealLine, setRevealLine] = useState<{ fileId: string; line: number } | null>(null);
  const [engine, setEngine] = useState<MapEngine | null>(null);
  const [activatedId, setActivatedId] = useState<string | null>(null);
  const historyRef = useRef(new NavigationHistory());
  const selectionRef = useRef<MapSelection | null>(null);
  const historyKeyRef = useRef("");
  const [historyFlags, setHistoryFlags] = useState({ back: false, forward: false });
  const navTimerRef = useRef<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 1080);
  const [ready, setReady] = useState(false);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const backend = useBackendStatus();
  const search = useSearch(workspace.displayDataset, workspace.project);
  const engineRef = useRef<MapEngine | null>(null);
  const preferencesRef = useRef<Preferences>({});
  const preferencesHydrated = useRef(false);
  const pendingCameraRestore = useRef(false);
  const lastCameraSave = useRef(0);
  const lastEpoch = useRef(0);

  const selectedNode = useMemo(() => {
    if (!selection) return null;
    return workspace.displayDataset.byId.get(selection.id) ?? null;
  }, [selection, workspace.displayDataset]);

  const dataset = workspace.renderDataset;
  const breadcrumb = useMemo(
    () => buildBreadcrumb(dataset, selection?.id ?? null),
    [dataset, selection?.id],
  );
  const mode = workspace.mode;
  const project = workspace.project;

  const handleEngineReady = useCallback((next: MapEngine | null) => {
    engineRef.current = next;
    setEngine(next);
  }, []);

  const handleLayout = useCallback((nextLayout: LayoutResult, nextDataset: CodeMapDataset) => {
    setLayout(nextLayout);
    setLayoutDataset(nextDataset);
    setReady(true);
    setLayoutBusy(false);
    setEngineError(null);
    if (historyRef.current.size === 0) {
      const snapshot = engineRef.current?.getSnapshot();
      if (snapshot) {
        historyRef.current.reset({
          camera: {
            x: snapshot.camera.x,
            y: snapshot.camera.y,
            zoom: snapshot.camera.zoom,
          },
          selectionId: null,
        });
        setHistoryFlags({ back: false, forward: false });
      }
    }
  }, []);

  const handleSelection = useCallback((next: MapSelection | null) => {
    setSelection(next);
    setActivatedId((current) => (current && next && current === next.id ? current : null));
  }, []);

  const handleError = useCallback((message: string) => {
    setEngineError(message);
    setReady(true);
  }, []);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const syncHistory = useCallback(() => {
    const history = historyRef.current;
    setHistoryFlags({ back: history.canBack, forward: history.canForward });
  }, []);

  const captureEntry = useCallback((selectionId?: string | null): NavEntry | null => {
    const snapshot = engineRef.current?.getSnapshot();
    if (!snapshot) return null;
    return {
      camera: {
        x: snapshot.camera.x,
        y: snapshot.camera.y,
        zoom: snapshot.camera.zoom,
      },
      selectionId: selectionId === undefined ? (selectionRef.current?.id ?? null) : selectionId,
    };
  }, []);

  const recordTarget = useCallback(
    (
      target: { x: number; y: number; zoom: number } | null,
      selectionId: string | null,
      options: { activatedId?: string | null; line?: number | null } = {},
    ) => {
      if (!target) return;
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
      historyRef.current.push({
        camera: target,
        selectionId,
        activatedId: options.activatedId ?? null,
        line: options.line ?? null,
      });
      syncHistory();
    },
    [syncHistory],
  );

  const navigateToNode = useCallback(
    (id: string, line?: number) => {
      const target = engineRef.current?.focusNode(id);
      if (!target) return false;
      const node = dataset?.byId.get(id);
      const activated = node?.type === "file" ? id : null;
      recordTarget(target, id, { activatedId: activated, line: line ?? null });
      setActivatedId(activated);
      setRevealLine(line !== undefined && node?.type === "file" ? { fileId: id, line } : null);
      return true;
    },
    [dataset, recordTarget],
  );

  const pushHistory = useCallback(() => {
    const entry = captureEntry();
    if (!entry) return;
    historyRef.current.push(entry);
    syncHistory();
  }, [captureEntry, syncHistory]);

  /** Debounced camera recording for continuous interactions (minimap). */
  const recordCameraSettle = useCallback(
    (delayMs = 320) => {
      if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
      navTimerRef.current = window.setTimeout(() => {
        navTimerRef.current = null;
        pushHistory();
      }, delayMs);
    },
    [pushHistory],
  );

  const applyHistory = useCallback((entry: NavEntry) => {
    const target = engineRef.current;
    if (!target) return;
    target.setCameraState(entry.camera);
    if (entry.selectionId) target.select(entry.selectionId);
    else target.select(null);
    setActivatedId(entry.activatedId ?? null);
    setRevealLine(
      entry.line !== undefined && entry.line !== null && entry.selectionId
        ? { fileId: entry.selectionId, line: entry.line }
        : null,
    );
  }, []);

  const goBack = useCallback(() => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    const entry = historyRef.current.back();
    if (entry) applyHistory(entry);
    syncHistory();
  }, [applyHistory, syncHistory]);

  const goForward = useCallback(() => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    const entry = historyRef.current.forward();
    if (entry) applyHistory(entry);
    syncHistory();
  }, [applyHistory, syncHistory]);

  const recenter = useCallback(() => {
    const target = engineRef.current?.recenter();
    recordTarget(target ?? null, selectionRef.current?.id ?? null);
  }, [recordTarget]);

  const zoomIn = useCallback(() => {
    engineRef.current?.zoomIn();
  }, []);

  const zoomOut = useCallback(() => {
    engineRef.current?.zoomOut();
  }, []);

  const navigate = useCallback((worldX: number, worldY: number) => {
    engineRef.current?.navigateTo(worldX, worldY);
    recordCameraSettle();
  }, [recordCameraSettle]);

  const focusSelected = useCallback(() => {
    if (!selection) return;
    navigateToNode(selection.id);
  }, [selection, navigateToNode]);

  const loadDemo = useCallback(() => {
    workspace.loadDemo();
    search.clear();
  }, [workspace, search]);

  const selectSearchResult = useCallback(
    (result: SearchResult) => {
      if (!navigateToNode(result.id, result.line)) return;
      if (window.innerWidth > 1080) setPanelOpen(true);
    },
    [navigateToNode],
  );

  useEffect(() => {
    const key = (workspace.project?.id ?? "demo") + ":" + workspace.openEpoch;
    if (historyKeyRef.current === key) return;
    historyKeyRef.current = key;
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    historyRef.current.reset();
    setHistoryFlags({ back: false, forward: false });
    setActivatedId(null);
    setRevealLine(null);
  }, [workspace.project?.id, workspace.openEpoch]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goForward();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [goBack, goForward]);

  useEffect(() => {
    let disposed = false;
    fetchPreferences()
      .then((values) => {
        if (disposed) return;
        preferencesRef.current = values;
        setPreferencesLoaded(true);
        const panel = values["ui.panelOpen"];
        if (typeof panel === "boolean" && window.innerWidth > 980) setPanelOpen(panel);
      })
      .catch(() => {
        setPreferencesLoaded(true);
        // The backend is optional; the demo remains fully usable without it.
      });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    void workspace.refreshProjects();
  }, [workspace.refreshProjects, backend.state]);

  useEffect(() => {
    if (!preferencesHydrated.current) {
      preferencesHydrated.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.panelOpen": panelOpen };
      savePreferences({ "ui.panelOpen": panelOpen }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [panelOpen]);

  useEffect(() => {
    if (workspace.openEpoch > 0) {
      pendingCameraRestore.current = workspace.mode === "project" && Boolean(workspace.project);
      lastCameraSave.current = 0;
    }
  }, [workspace.openEpoch]);

  useEffect(() => {
    if (!preferencesLoaded || !pendingCameraRestore.current || !project) return;
    if (!layoutDataset || layoutDataset !== workspace.renderDataset) return;
    if (layoutDataset.projectId !== project.id) return;
    const stored = preferencesRef.current["ui.camera." + project.id];
    if (isStoredCamera(stored)) {
      engineRef.current?.setCameraState(stored);
    }
    pendingCameraRestore.current = false;
  }, [layoutDataset, workspace.renderDataset, project, preferencesLoaded]);

  useEffect(() => {
    if (mode !== "project" || !project || !snapshot) return;
    if (!layoutDataset || layoutDataset !== workspace.renderDataset) return;
    const now = performance.now();
    if (now - lastCameraSave.current < 2_500) return;
    lastCameraSave.current = now;
    const camera: StoredCamera = {
      x: snapshot.camera.x,
      y: snapshot.camera.y,
      zoom: snapshot.camera.zoom,
    };
    const key = "ui.camera." + project.id;
    preferencesRef.current = { ...preferencesRef.current, [key]: camera };
    savePreferences({ [key]: camera }).catch(() => {
      // Best effort only.
    });
  }, [snapshot, mode, project, layoutDataset, workspace.renderDataset]);

  useEffect(() => {
    if (backend.lastEvent) workspace.applyRealtimeEvent(backend.lastEvent);
  }, [backend.lastEvent]);


  useEffect(() => {
    if (backend.epoch <= 0) return;
    if (lastEpoch.current !== 0 && lastEpoch.current !== backend.epoch) {
      void workspace.refreshProjects();
      if (workspace.project) void workspace.refresh();
    }
    lastEpoch.current = backend.epoch;
  }, [backend.epoch, workspace.project?.id, workspace.refresh, workspace.refreshProjects]);

  const currentDataset = workspace.displayDataset;
  const currentProjectName = currentDataset.projectName;
  const busy = !ready || Boolean(workspace.loading) || layoutBusy;
  const showComputeOverlay = Boolean(workspace.loading) || (ready && layoutBusy);
  const activeError = workspace.error ?? engineError;

  return (
    <div className={styles.app}>
      <TopBar
        projectName={currentProjectName}
        version={backend.version}
        fileCount={currentDataset.stats.files}
        folderCount={currentDataset.stats.folders}
        mode={mode}
        panelOpen={panelOpen}
        busy={busy}
        search={search}
        onTogglePanel={() => setPanelOpen((value) => !value)}
        onRecenter={recenter}
        onLoadDemo={loadDemo}
        demoFileCount={DEMO_FILE_COUNT}
        onOpenProject={() => {
          setProjectDialogOpen(true);
          void workspace.refreshProjects();
        }}
        onSelectSearchResult={selectSearchResult}
      />
      <div className={styles.workspace}>
        <main className={styles.mapShell}>
          <MapCanvas
            dataset={dataset}
            loadOptions={workspace.loadOptions}
            ready={ready}
            error={engineError}
            onSnapshot={setSnapshot}
            onSelection={handleSelection}
            onLayout={handleLayout}
            onLayoutStatus={setLayoutBusy}
            onActivate={(next, target) => {
              recordTarget(target, next.id, {
                activatedId: next.kind === "file" ? next.id : null,
              });
              setActivatedId(next.kind === "file" ? next.id : null);
              setRevealLine(null);
            }}
            onError={handleError}
            onEngineReady={handleEngineReady}
          />
          <MapNavigation
            items={breadcrumb}
            canBack={historyFlags.back}
            canForward={historyFlags.forward}
            onBack={goBack}
            onForward={goForward}
            onHome={() => {
              const target = engineRef.current?.recenter();
              recordTarget(target ?? null, selectionRef.current?.id ?? null);
            }}
            onNavigate={(id) => {
              if (id === dataset?.rootId) {
                const target = engineRef.current?.recenter();
                recordTarget(target ?? null, null);
              } else {
                navigateToNode(id);
              }
            }}
          />
          <CodeOverlay
            engine={engine}
            dataset={dataset}
            selection={selection}
            activatedId={activatedId}
            readingLine={
              revealLine && revealLine.fileId === selection?.id ? revealLine.line : null
            }
            panelOpen={panelOpen}
            onCloseReading={() => {
              // Keep the selection and breadcrumb; only the card closes.
              setActivatedId(null);
              setRevealLine(null);
              document.querySelector<HTMLCanvasElement>("canvas.codemap-canvas")?.focus();
            }}
          />
          <ZoomHud
            snapshot={snapshot}
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            onRecenter={recenter}
          />
          <Minimap layout={layout} snapshot={snapshot} onNavigate={navigate} />
          <div className={styles.mapBadge}>
            <span
              className={styles.badgeDot + " " + (mode === "project" ? styles.badgeDotReal : "")}
            />
            {!snapshot
              ? "Initialisation"
              : snapshot.lod === "far"
                ? snapshot.totalFiles.toLocaleString("fr-FR") + " fichiers · vue d'ensemble"
                : snapshot.visibleFiles.toLocaleString("fr-FR") + " fichiers visibles"}
            {mode === "project" && project ? (
              <span className={styles.badgeProject}>révision {project.revision}</span>
            ) : null}
          </div>

          {showComputeOverlay ? (
            <div className={styles.scanOverlay}>
              <div className={styles.scanCard}>
                <span className={styles.scanSpinner} aria-hidden="true" />
                <div className={styles.scanText}>
                  <strong>
                    {workspace.loading?.message ?? "Calcul de la carte…"}
                  </strong>
                  <span>
                    {workspace.loading
                      ? workspace.loading.total > 1
                        ? formatNumber(workspace.loading.loaded) +
                          " / " +
                          formatNumber(workspace.loading.total) +
                          " éléments"
                        : "Préparation…"
                      : "Placement incrémental hors thread principal"}
                  </span>
                </div>
                {workspace.loading && workspace.loading.total > 1 ? (
                  <div className={styles.progressTrack}>
                    <span
                      style={{
                        width:
                          Math.min(
                            100,
                            Math.round(
                              (workspace.loading.loaded / workspace.loading.total) * 100,
                            ),
                          ) + "%",
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {activeError ? (
            <div className={styles.errorToast}>
              <div>
                <strong>Erreur locale</strong>
                <span>{activeError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  workspace.clearError();
                  setEngineError(null);
                }}
              >
                Fermer
              </button>
            </div>
          ) : null}
        </main>
        <SidePanel
          open={panelOpen}
          dataset={workspace.displayDataset}
          layout={layout}
          snapshot={snapshot}
          selected={selectedNode}
          project={project}
          mode={mode}
          onRevealLine={(fileId, line) => {
            navigateToNode(fileId, line);
          }}
          onReadFile={(fileId) => {
            navigateToNode(fileId);
          }}
          backend={backend}
          onOpenProject={() => {
            setProjectDialogOpen(true);
            void workspace.refreshProjects();
          }}
          onClose={() => setPanelOpen(false)}
          onFocusSelected={focusSelected}
          onClearSelection={() => {
            engineRef.current?.select(null);
            setActivatedId(null);
            setRevealLine(null);
          }}
        />
      </div>

      <ProjectDialog
        open={projectDialogOpen}
        mode={mode}
        activeProject={project}
        projects={workspace.projects}
        loading={workspace.loading}
        error={workspace.error}
        onClose={() => setProjectDialogOpen(false)}
        onPick={() => {
          setProjectDialogOpen(false);
          void workspace.pickAndOpen();
        }}
        onOpenRecent={(projectId) => {
          setProjectDialogOpen(false);
          void workspace.openRecent(projectId);
        }}
        onRefresh={() => void workspace.refresh()}
        onSaveExclusions={(patterns) => void workspace.setExclusions(patterns)}
      />
    </div>
  );
}

function isStoredCamera(value: unknown): value is StoredCamera {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.x === "number" &&
    typeof candidate.y === "number" &&
    typeof candidate.zoom === "number" &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y) &&
    Number.isFinite(candidate.zoom)
  );
}
