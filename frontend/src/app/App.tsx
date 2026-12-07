import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CodeMapDataset, MapSelection, MapSnapshot } from "../types";
import type { LayoutResult } from "../types/layout";
import { TopBar } from "../components/TopBar";
import { MapCanvas } from "../components/MapCanvas";
import { Minimap } from "../components/Minimap";
import { ZoomHud } from "../components/ZoomHud";
import { SidePanel } from "../components/SidePanel";
import { CodeOverlay } from "../components/CodeOverlay";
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
  }, []);

  const handleSelection = useCallback((next: MapSelection | null) => {
    setSelection(next);
    setActivatedId((current) => (current && next && current === next.id ? current : null));
  }, []);

  const handleError = useCallback((message: string) => {
    setEngineError(message);
    setReady(true);
  }, []);

  const recenter = useCallback(() => {
    engineRef.current?.recenter();
  }, []);

  const zoomIn = useCallback(() => {
    engineRef.current?.zoomIn();
  }, []);

  const zoomOut = useCallback(() => {
    engineRef.current?.zoomOut();
  }, []);

  const navigate = useCallback((worldX: number, worldY: number) => {
    engineRef.current?.navigateTo(worldX, worldY);
  }, []);

  const focusSelected = useCallback(() => {
    if (selection) engineRef.current?.focusNode(selection.id);
  }, [selection]);

  const loadDemo = useCallback(() => {
    workspace.loadDemo();
    search.clear();
  }, [workspace, search]);

  const selectSearchResult = useCallback(
    (result: SearchResult) => {
      engineRef.current?.focusNode(result.id);
      setActivatedId(result.id);
      if (result.line) setRevealLine({ fileId: result.id, line: result.line });
      else setRevealLine(null);
      if (window.innerWidth > 760) setPanelOpen(true);
    },
    [],
  );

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
            onActivate={(next) => {
              if (next.kind === "file") setActivatedId(next.id);
            }}
            onError={handleError}
            onEngineReady={handleEngineReady}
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
              engineRef.current?.select(null);
              setActivatedId(null);
              setRevealLine(null);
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
            engineRef.current?.focusNode(fileId);
            setActivatedId(fileId);
            setRevealLine({ fileId, line });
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
