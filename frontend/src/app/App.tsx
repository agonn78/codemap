import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  CodeMapDataset,
  MapColorMode,
  MapSelection,
  MapSnapshot,
  ResolvedTheme,
  ThemePreference,
} from "../types";
import type { LayoutResult } from "../types/layout";
import { TopBar } from "../components/TopBar";
import { MapCanvas } from "../components/MapCanvas";
import { Minimap } from "../components/Minimap";
import { ZoomHud } from "../components/ZoomHud";
import { CommandPalette, type PaletteAction } from "../components/CommandPalette";
import { ShortcutsDialog } from "../components/ShortcutsDialog";
import { SettingsDialog } from "../components/SettingsDialog";
import { MapLegend } from "../components/MapLegend";
import { useGit } from "../features/git/useGit";
import { GridIcon, SlidersIcon } from "../components/icons";
import { SidePanel } from "../components/SidePanel";
import { MapNavigation } from "../components/MapNavigation";
import {
  buildBreadcrumb,
  NavigationHistory,
  type NavEntry,
} from "../features/navigation/navigationHistory";
import { ProjectDialog } from "../components/ProjectDialog";
import { PerfHud } from "../components/PerfHud";
import type { SearchResult } from "../features/search/useSearch";
import { useSearch } from "../features/search/useSearch";
import { useProjectWorkspace } from "../features/project/useProjectWorkspace";
import { MapEngine } from "../canvas/engine/MapEngine";
import { MapSnapshotStore, useMapSnapshot } from "../canvas/engine/snapshotStore";
import { DEFAULT_ZOOM_SPEED, sanitizeZoomSpeed } from "../canvas/camera/zoomSpeed";
import { DEFAULT_PAN_SPEED, sanitizePanSpeed } from "../canvas/camera/panSpeed";
import {
  DEFAULT_SCROLL_MODE,
  sanitizeScrollMode,
  type ScrollMode,
} from "../canvas/camera/scrollMode";
import { dispatchSearchStep } from "../features/search/searchEvents";
import { loadRecentIds, rememberRecentId } from "../features/navigation/recentFiles";
import { loadFavoriteIds, toggleFavoriteId } from "../features/navigation/favorites";
import {
  DEFAULT_READING_SCRIM,
  loadReadingScrim,
  sanitizeReadingScrim,
} from "../canvas/code/readingPreferences";
import {
  DEFAULT_CODE_FONT,
  DEFAULT_CODE_FONT_CUSTOM,
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_CODE_LIGATURES,
  DEFAULT_CODE_LINE_HEIGHT,
  applyCodeTypography,
  sanitizeCodeFontId,
  sanitizeCodeFontSize,
  sanitizeCodeLineHeight,
  sanitizeCustomFontFamily,
  type CodeFontId,
} from "../canvas/code/codeTypography";
import {
  DEFAULT_THEME_PREFERENCE,
  applyTheme,
  resolveTheme,
  sanitizeThemePreference,
  systemTheme,
  watchSystemTheme,
} from "../utils/theme";
import { fetchPreferences, savePreferences } from "../services/api";
import { useBackendStatus } from "../hooks/useBackendStatus";
import { useObservatory } from "../features/observatory/useObservatory";
import { useRelations } from "../features/relations/useRelations";
import { useAI } from "../features/ai/useAI";
import {
  DEFAULT_RELATION_FILTERS,
  type RelationFilters,
} from "../features/relations/model";
import { RelationsOverlay } from "../components/RelationsOverlay";
import {
  DEFAULT_FEATURES,
  featurePresetFlags,
  sanitizeFeatureFlags,
  type FeatureFlags,
  type FeatureId,
  type FeaturePreset,
} from "../features/preferences/features";
import { formatNumber } from "../utils/format";
import styles from "./App.module.css";

const loadCodeOverlay = () => import("../components/CodeOverlay");
const CodeOverlay = lazy(() =>
  loadCodeOverlay().then((module) => ({ default: module.CodeOverlay })),
);
const ObservatoryPanel = lazy(() =>
  import("../components/ObservatoryPanel").then((module) => ({
    default: module.ObservatoryPanel,
  })),
);
const RelationsPanel = lazy(() =>
  import("../components/RelationsPanel").then((module) => ({
    default: module.RelationsPanel,
  })),
);
const AiExplainPanel = lazy(() =>
  import("../components/AiExplainPanel").then((module) => ({
    default: module.AiExplainPanel,
  })),
);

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
  const [snapshotStore] = useState(() => new MapSnapshotStore());
  const [selection, setSelection] = useState<MapSelection | null>(null);
  const [recentFileIds, setRecentFileIds] = useState<string[]>(() => loadRecentIds());
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteIds());
  const [revealLine, setRevealLine] = useState<{ fileId: string; line: number } | null>(null);
  const [engine, setEngine] = useState<MapEngine | null>(null);
  const [activatedId, setActivatedId] = useState<string | null>(null);
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null);
  const autoFocusExitingRef = useRef(false);
  const historyRef = useRef(new NavigationHistory());
  const selectionRef = useRef<MapSelection | null>(null);
  const historyKeyRef = useRef("");
  const [historyFlags, setHistoryFlags] = useState({ back: false, forward: false });
  const navTimerRef = useRef<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 1080);
  const [zoomSpeed, setZoomSpeed] = useState(DEFAULT_ZOOM_SPEED);
  const [panSpeed, setPanSpeed] = useState(DEFAULT_PAN_SPEED);
  const [scrollMode, setScrollMode] = useState<ScrollMode>(DEFAULT_SCROLL_MODE);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [minimapVisible, setMinimapVisible] = useState(true);
  const [readingScrim, setReadingScrim] = useState(() => loadReadingScrim());
  const [codeFont, setCodeFont] = useState<CodeFontId>(DEFAULT_CODE_FONT);
  const [codeFontCustom, setCodeFontCustom] = useState(DEFAULT_CODE_FONT_CUSTOM);
  const [codeFontSize, setCodeFontSize] = useState(DEFAULT_CODE_FONT_SIZE);
  const [codeLineHeight, setCodeLineHeight] = useState(DEFAULT_CODE_LINE_HEIGHT);
  const [codeLigatures, setCodeLigatures] = useState(DEFAULT_CODE_LIGATURES);
  const [features, setFeatures] = useState<FeatureFlags>(DEFAULT_FEATURES);
  const [themePreference, setThemePreference] = useState<ThemePreference>(
    DEFAULT_THEME_PREFERENCE,
  );
  const [relationsOpen, setRelationsOpen] = useState(false);
  const [relationsGranularity, setRelationsGranularity] = useState<
    "auto" | "file" | "folder"
  >("auto");
  const [relationFilters, setRelationFilters] =
    useState<RelationFilters>(DEFAULT_RELATION_FILTERS);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiFileId, setAiFileId] = useState<string | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => systemTheme());
  const [colorMode, setColorMode] = useState<MapColorMode>("language");
  const [legendOpen, setLegendOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [perfEnabled] = useState(
    () => new URLSearchParams(window.location.search).get("perf") === "1",
  );
  const backend = useBackendStatus();
  const search = useSearch(workspace.displayDataset, workspace.project);
  const engineRef = useRef<MapEngine | null>(null);
  const preferencesRef = useRef<Preferences>({});
  const preferencesHydrated = useRef(false);
  const pendingCameraRestore = useRef(false);
  const lastSavedCamera = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const lastEpoch = useRef(0);

  const selectedNode = useMemo(() => {
    if (!selection) return null;
    return workspace.displayDataset.byId.get(selection.id) ?? null;
  }, [selection, workspace.displayDataset]);
  const aiFileNode = useMemo(() => {
    if (!aiFileId) return null;
    const node = workspace.displayDataset.byId.get(aiFileId);
    return node?.type === "file" ? node : null;
  }, [aiFileId, workspace.displayDataset]);

  const dataset = workspace.renderDataset;
  const favoriteNodes = useMemo<SearchResult[]>(() => {
    return favoriteIds
      .flatMap((id) => {
        const node = dataset?.byId.get(id);
        if (!node || node.type === "folder" && node.path === "") return [];
        return [{
          id: node.id,
          name: node.name,
          path: node.path,
          type: node.type,
          language: node.type === "file" ? node.language : undefined,
          extension: node.type === "file" ? node.extension : undefined,
        }];
      })
      .slice(0, 6);
  }, [dataset, favoriteIds]);
  const recentNodes = useMemo<SearchResult[]>(() => {
    return recentFileIds
      .flatMap((id) => {
        const node = dataset?.byId.get(id);
        if (!node || node.type !== "file") return [];
        return [{
          id: node.id,
          name: node.name,
          path: node.path,
          type: "file" as const,
          language: node.language,
          extension: node.extension,
        }];
      })
      .slice(0, 6);
  }, [dataset, recentFileIds]);
  const breadcrumb = useMemo(
    () => buildBreadcrumb(dataset, selection?.id ?? null),
    [dataset, selection?.id],
  );
  const mode = workspace.mode;
  const project = workspace.project;
  const git = useGit(
    features.git ? (project?.id ?? null) : null,
    panelOpen || colorMode === "git",
  );
  const observatory = useObservatory({
    project,
    dataset: workspace.displayDataset,
  });
  const relationsFocusId = selection?.kind === "file" ? selection.id : null;
  const effectiveRelationGranularity = useMemo<"file" | "folder">(() => {
    if (relationsGranularity !== "auto") return relationsGranularity;
    return workspace.displayDataset.stats.files > 500 ? "folder" : "file";
  }, [relationsGranularity, workspace.displayDataset.stats.files]);
  const relations = useRelations({
    enabled: relationsOpen && features.relations,
    project,
    dataset: workspace.displayDataset,
    focusId: relationsFocusId,
    granularity: effectiveRelationGranularity,
  });
  const ai = useAI({
    open: aiOpen && features.aiExplain,
    fileId: aiFileId,
    featureEnabled: features.aiExplain,
  });

  useEffect(() => {
    const pulse = observatory.pulse;
    if (!pulse) return;
    engineRef.current?.pulseFile(pulse.fileId, pulse.color);
  }, [observatory.pulse]);

  const handleEngineReady = useCallback(
    (next: MapEngine | null) => {
      engineRef.current = next;
      setEngine(next);
      if (perfEnabled) {
        (window as Window & { __codemapEngine?: MapEngine | null }).__codemapEngine = next;
      }
    },
    [perfEnabled],
  );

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
    // Auto-focus exit clears the map selection without closing a reading
    // window the user opened manually.
    if (autoFocusExitingRef.current) return;
    setActivatedId((current) => (current && next && current === next.id ? current : null));
  }, []);

  const handleAutoFocus = useCallback((fileId: string | null) => {
    if (fileId === null) {
      autoFocusExitingRef.current = true;
      queueMicrotask(() => {
        autoFocusExitingRef.current = false;
      });
    }
    setAutoFocusId(fileId);
  }, []);

  const handleSnapshot = useCallback(
    (next: MapSnapshot) => {
      snapshotStore.set(next);
    },
    [snapshotStore],
  );

  const handleError = useCallback((message: string) => {
    setEngineError(message);
    setReady(true);
  }, []);

  useEffect(() => {
    selectionRef.current = selection;
    if (selection?.kind !== "file") return;
    setRecentFileIds((current) => {
      if (current[0] === selection.id) return current;
      return rememberRecentId(selection.id);
    });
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

  const focusSearch = useCallback(() => {
    const input = document.getElementById("global-search-input");
    if (input instanceof HTMLInputElement && input.offsetParent !== null) {
      input.focus();
      input.select();
      return;
    }
    setCommandOpen(true);
  }, []);

  const resetInteraction = useCallback(() => {
    setZoomSpeed(1);
    setPanSpeed(1);
    setScrollMode(DEFAULT_SCROLL_MODE);
    setHudVisible(true);
    setMinimapVisible(true);
    setReadingScrim(DEFAULT_READING_SCRIM);
    setCodeFont(DEFAULT_CODE_FONT);
    setCodeFontCustom(DEFAULT_CODE_FONT_CUSTOM);
    setCodeFontSize(DEFAULT_CODE_FONT_SIZE);
    setCodeLineHeight(DEFAULT_CODE_LINE_HEIGHT);
    setCodeLigatures(DEFAULT_CODE_LIGATURES);
    setThemePreference(DEFAULT_THEME_PREFERENCE);
    setFeatures(DEFAULT_FEATURES);
  }, []);

  const changeFeature = useCallback((id: FeatureId, enabled: boolean) => {
    setFeatures((current) => ({ ...current, [id]: enabled }));
  }, []);

  const applyFeaturePreset = useCallback((preset: FeaturePreset) => {
    setFeatures(featurePresetFlags(preset));
  }, []);

  const paletteActions = useMemo<PaletteAction[]>(
    () => [
      {
        id: "recenter",
        label: "Recentrer la carte",
        hint: "F / 0",
        keywords: "accueil fit home",
        run: recenter,
      },
      {
        id: "zoom-in",
        label: "Zoom avant",
        hint: "+ · Page↑",
        run: zoomIn,
      },
      {
        id: "zoom-out",
        label: "Zoom arrière",
        hint: "− · Page↓",
        run: zoomOut,
      },
      {
        id: "panel",
        label: panelOpen ? "Masquer le panneau" : "Afficher le panneau",
        hint: "Inspection",
        keywords: "side panel details",
        run: () => setPanelOpen((value) => !value),
      },
      {
        id: "project",
        label: "Ouvrir un projet…",
        hint: "Dossier local",
        keywords: "folder open recent",
        run: () => {
          setProjectDialogOpen(true);
          void workspace.refreshProjects();
        },
      },
      {
        id: "demo",
        label: "Recharger la démonstration",
        hint: "10 000 fichiers",
        keywords: "demo exemple",
        run: loadDemo,
      },
      {
        id: "hud",
        label: hudVisible ? "Masquer le HUD de zoom" : "Afficher le HUD de zoom",
        hint: "H",
        keywords: "overlay zoom vitesses",
        run: () => setHudVisible((value) => !value),
      },
      {
        id: "minimap",
        label: minimapVisible ? "Masquer la mini-carte" : "Afficher la mini-carte",
        hint: "M",
        keywords: "minimap overview",
        run: () => setMinimapVisible((value) => !value),
      },
      {
        id: "git-refresh",
        label: "Actualiser l'état Git",
        hint: "Branche et diffs",
        keywords: "git status diff commits",
        run: git.refresh,
      },
      {
        id: "legend",
        label: legendOpen ? "Masquer la légende" : "Afficher la légende",
        hint: "L",
        keywords: "couleurs langage taille age",
        run: () => setLegendOpen((value) => !value),
      },
      {
        id: "relations",
        label: relationsOpen ? "Désactiver les relations" : "Afficher les relations",
        hint: "R",
        keywords: "dépendances imports includes architecture graphe",
        run: () => setRelationsOpen((value) => !value),
      },
      {
        id: "ai-explain",
        label: "Expliquer le fichier avec l'IA",
        hint: "IA locale · exp.",
        keywords: "explain qwen résumé architecture compréhension",
        run: () => {
          if (selectedNode?.type !== "file") return;
          setAiFileId(selectedNode.id);
          setAiOpen(true);
          if (observatory.panelOpen) observatory.setPanelOpen(false);
        },
      },
      {
        id: "shortcuts",
        label: "Raccourcis clavier",
        hint: "?",
        keywords: "aide help keyboard",
        run: () => setShortcutsOpen(true),
      },
      {
        id: "settings",
        label: "Configuration et fonctionnalités",
        hint: "Préférences",
        keywords: "preferences features fonctionnalités zoom pan trackpad",
        run: () => setSettingsOpen(true),
      },
    ].filter((action) => {
      if (action.id === "hud") return features.zoomHud;
      if (action.id === "minimap") return features.minimap;
      if (action.id === "legend") return features.legend;
      if (action.id === "relations") return features.relations;
      if (action.id === "ai-explain") {
        return features.aiExplain && Boolean(project) && selectedNode?.type === "file";
      }
      if (action.id === "git-refresh") return features.git;
      return true;
    }),
    [
      features.aiExplain,
      features.git,
      features.legend,
      features.minimap,
      features.relations,
      features.zoomHud,
      git.refresh,
      hudVisible,
      legendOpen,
      loadDemo,
      minimapVisible,
      observatory,
      panelOpen,
      project,
      recenter,
      relationsOpen,
      selectedNode,
      workspace.refreshProjects,
      zoomIn,
      zoomOut,
    ],
  );

  useEffect(() => {
    const load = (): void => {
      void loadCodeOverlay();
    };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(load, { timeout: 3_000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(load, 1_500);
    return () => window.clearTimeout(timer);
  }, []);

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
    if (!features.navigation) return;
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
  }, [features.navigation, goBack, goForward]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target;
      const element = target instanceof HTMLElement ? target : null;
      const inEditable =
        element !== null &&
        (element.tagName === "INPUT" ||
          element.tagName === "TEXTAREA" ||
          element.tagName === "SELECT" ||
          element.isContentEditable);
      const inCodeMirror = element !== null && element.closest(".cm-editor") !== null;
      const mod = event.metaKey || event.ctrlKey;
      const dialogOpen = commandOpen || shortcutsOpen || settingsOpen || projectDialogOpen;

      if (mod && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "k") {
          if (projectDialogOpen) return;
          event.preventDefault();
          event.stopPropagation();
          setCommandOpen((value) => !value);
          setShortcutsOpen(false);
          setSettingsOpen(false);
          return;
        }
        if (key === "f") {
          if (inCodeMirror || dialogOpen) return;
          event.preventDefault();
          focusSearch();
          return;
        }
        if (key === "g") {
          if (inCodeMirror || dialogOpen) return;
          event.preventDefault();
          if (!search.open && search.query.trim()) search.setQuery(search.query);
          window.setTimeout(() => dispatchSearchStep(event.shiftKey ? -1 : 1), 0);
          return;
        }
        if (key === "[" || key === "]") {
          if (!features.navigation || inEditable || dialogOpen) return;
          event.preventDefault();
          if (key === "[") goBack();
          else goForward();
          return;
        }
      }

      if (!mod && !event.altKey && !dialogOpen && !inEditable) {
        const plain = event.key.toLowerCase();
        if (plain === "h" && features.zoomHud) {
          event.preventDefault();
          setHudVisible((value) => !value);
          return;
        }
        if (plain === "m" && features.minimap) {
          event.preventDefault();
          setMinimapVisible((value) => !value);
          return;
        }
        if (plain === "l" && features.legend) {
          event.preventDefault();
          setLegendOpen((value) => !value);
          return;
        }
        if (plain === "r" && features.relations) {
          event.preventDefault();
          setRelationsOpen((value) => !value);
          return;
        }
      }

      if (!mod && !event.altKey && !dialogOpen && !inEditable && event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (!mod && !event.altKey && !dialogOpen && !inEditable && event.key === "Enter") {
        if (element && (element.tagName === "BUTTON" || element.tagName === "A")) return;
        if (element?.getAttribute("role") === "button") return;
        if (selectedNode?.type === "file") {
          event.preventDefault();
          navigateToNode(selectedNode.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    commandOpen,
    features,
    focusSearch,
    goBack,
    goForward,
    navigateToNode,
    projectDialogOpen,
    search,
    selectedNode,
    settingsOpen,
    shortcutsOpen,
  ]);

  useEffect(() => {
    const update = (): void => {
      setResolvedTheme(resolveTheme(themePreference, systemTheme() === "dark"));
    };
    update();
    if (themePreference !== "system") return;
    return watchSystemTheme(update);
  }, [themePreference]);

  useLayoutEffect(() => {
    applyTheme(resolvedTheme);
  }, [resolvedTheme]);

  useLayoutEffect(() => {
    applyCodeTypography({
      fontId: codeFont,
      customFamily: codeFontCustom,
      fontSize: codeFontSize,
      lineHeight: codeLineHeight,
      ligatures: codeLigatures,
    });
  }, [codeFont, codeFontCustom, codeFontSize, codeLineHeight, codeLigatures]);

  useEffect(() => {
    let disposed = false;
    fetchPreferences()
      .then((values) => {
        if (disposed) return;
        preferencesRef.current = values;
        setPreferencesLoaded(true);
        const panel = values["ui.panelOpen"];
        if (typeof panel === "boolean" && window.innerWidth > 980) setPanelOpen(panel);
        setZoomSpeed(sanitizeZoomSpeed(values["ui.zoomSpeed"]));
        setPanSpeed(sanitizePanSpeed(values["ui.panSpeed"]));
        setScrollMode(sanitizeScrollMode(values["ui.scrollMode"]));
        const hud = values["ui.hudVisible"];
        if (typeof hud === "boolean") setHudVisible(hud);
        const minimap = values["ui.minimapVisible"];
        if (typeof minimap === "boolean") setMinimapVisible(minimap);
        setReadingScrim(sanitizeReadingScrim(values["ui.readingScrim"]));
        setCodeFont(sanitizeCodeFontId(values["ui.codeFont"]));
        setCodeFontCustom(sanitizeCustomFontFamily(values["ui.codeFontCustom"]));
        setCodeFontSize(sanitizeCodeFontSize(values["ui.codeFontSize"]));
        setCodeLineHeight(sanitizeCodeLineHeight(values["ui.codeLineHeight"]));
        if (typeof values["ui.codeLigatures"] === "boolean") {
          setCodeLigatures(values["ui.codeLigatures"]);
        }
        setFeatures(sanitizeFeatureFlags(values["ui.features"]));
        setThemePreference(sanitizeThemePreference(values["ui.theme"]));
        const mode = values["ui.colorMode"];
        if (mode === "language" || mode === "size" || mode === "age" || mode === "git") {
          setColorMode(mode);
        }
        const legend = values["ui.legendOpen"];
        if (typeof legend === "boolean") setLegendOpen(legend);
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
    engineRef.current?.setZoomSpeed(zoomSpeed);
  }, [zoomSpeed, engine]);

  useEffect(() => {
    engineRef.current?.setPanSpeed(panSpeed);
  }, [panSpeed, engine]);

  useEffect(() => {
    engineRef.current?.setScrollMode(scrollMode);
  }, [scrollMode, engine]);

  useEffect(() => {
    engineRef.current?.setColorMode(colorMode, git.statuses);
  }, [colorMode, git.statuses, engine]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.zoomSpeed": zoomSpeed };
      savePreferences({ "ui.zoomSpeed": zoomSpeed }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [zoomSpeed, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.panSpeed": panSpeed };
      savePreferences({ "ui.panSpeed": panSpeed }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [panSpeed, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.scrollMode": scrollMode };
      savePreferences({ "ui.scrollMode": scrollMode }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [scrollMode, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.hudVisible": hudVisible };
      savePreferences({ "ui.hudVisible": hudVisible }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [hudVisible, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.minimapVisible": minimapVisible };
      savePreferences({ "ui.minimapVisible": minimapVisible }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [minimapVisible, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.readingScrim": readingScrim };
      savePreferences({ "ui.readingScrim": readingScrim }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [readingScrim, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      const values = {
        "ui.codeFont": codeFont,
        "ui.codeFontCustom": codeFontCustom,
        "ui.codeFontSize": codeFontSize,
        "ui.codeLineHeight": codeLineHeight,
        "ui.codeLigatures": codeLigatures,
      };
      preferencesRef.current = { ...preferencesRef.current, ...values };
      savePreferences(values).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [codeFont, codeFontCustom, codeFontSize, codeLineHeight, codeLigatures, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.colorMode": colorMode };
      savePreferences({ "ui.colorMode": colorMode }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [colorMode, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.theme": themePreference };
      savePreferences({ "ui.theme": themePreference }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [themePreference, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.legendOpen": legendOpen };
      savePreferences({ "ui.legendOpen": legendOpen }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [legendOpen, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      preferencesRef.current = { ...preferencesRef.current, "ui.features": features };
      savePreferences({ "ui.features": features }).catch(() => {
        // Offline mode: preference persistence is best effort.
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [features, preferencesLoaded]);

  useEffect(() => {
    if (!features.git && colorMode === "git") setColorMode("language");
  }, [features.git, colorMode]);

  useEffect(() => {
    if (!features.legend && legendOpen) setLegendOpen(false);
  }, [features.legend, legendOpen]);

  useEffect(() => {
    if (!features.relations && relationsOpen) setRelationsOpen(false);
  }, [features.relations, relationsOpen]);

  useEffect(() => {
    if (!features.aiExplain && aiOpen) setAiOpen(false);
  }, [features.aiExplain, aiOpen]);

  useEffect(() => {
    setAiOpen(false);
    setAiFileId(null);
  }, [workspace.project?.id, workspace.openEpoch]);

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
      lastSavedCamera.current = null;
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
    if (mode !== "project" || !project) return;
    if (!layoutDataset || layoutDataset !== workspace.renderDataset) return;
    const projectId = project.id;
    const save = (): void => {
      // The camera lives in the engine; reading it on a timer keeps snapshot
      // publication out of React's render path.
      if (pendingCameraRestore.current) return;
      const snapshot = engineRef.current?.getSnapshot();
      if (!snapshot) return;
      const camera = snapshot.camera;
      const previous = lastSavedCamera.current;
      if (
        previous &&
        previous.x === camera.x &&
        previous.y === camera.y &&
        previous.zoom === camera.zoom
      ) {
        return;
      }
      lastSavedCamera.current = { x: camera.x, y: camera.y, zoom: camera.zoom };
      const stored: StoredCamera = {
        x: camera.x,
        y: camera.y,
        zoom: camera.zoom,
      };
      const key = "ui.camera." + projectId;
      preferencesRef.current = { ...preferencesRef.current, [key]: stored };
      savePreferences({ [key]: stored }).catch(() => {
        // Best effort only.
      });
    };
    const timer = window.setInterval(save, 2_500);
    return () => window.clearInterval(timer);
  }, [mode, project, layoutDataset, workspace.renderDataset]);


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
        mode={mode}
        panelOpen={panelOpen}
        showSearch={features.search}
        liveActive={Boolean(observatory.session)}
        livePaused={observatory.paused}
        onToggleLive={() => {
          setAiOpen(false);
          observatory.togglePanel();
        }}
        showRelations={features.relations}
        relationsActive={relationsOpen}
        onToggleRelations={() => setRelationsOpen((value) => !value)}
        showAI={features.aiExplain && mode === "project"}
        aiOpen={aiOpen}
        aiStatusLabel={
          ai.status?.engine.state === "ready"
            ? "moteur prêt"
            : ai.status?.model.present
              ? "modèle prêt"
              : "modèle non installé"
        }
        onToggleAI={() => {
          if (aiOpen) {
            setAiOpen(false);
            return;
          }
          setAiFileId(selection?.kind === "file" ? selection.id : null);
          setAiOpen(true);
        }}
        busy={busy}
        search={search}
        onTogglePanel={() => setPanelOpen((value) => !value)}
        onOpenSettings={() => setSettingsOpen(true)}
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
            onSnapshot={handleSnapshot}
            onSelection={handleSelection}
            onLayout={handleLayout}
            onLayoutStatus={setLayoutBusy}
            onAutoFocus={handleAutoFocus}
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
          {features.relations && relationsOpen ? (
            <RelationsOverlay
              engine={engine}
              layout={layout}
              overview={relations.overview}
              neighborhood={relations.neighborhood}
              focusId={relationsFocusId}
              filters={relationFilters}
            />
          ) : null}
          {features.navigation ? (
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
          ) : null}
          <Suspense fallback={null}>
            <CodeOverlay
              engine={engine}
              dataset={dataset}
              selection={selection}
              activatedId={activatedId}
              autoFocusId={autoFocusId}
              readingLine={
                revealLine && revealLine.fileId === selection?.id ? revealLine.line : null
              }
              panelOpen={panelOpen}
              readingScrimOpacity={readingScrim}
              multiWindow={features.multiWindow}
              onCloseReading={() => {
                // Keep the selection and breadcrumb; only the card closes.
                setActivatedId(null);
                setRevealLine(null);
                document.querySelector<HTMLCanvasElement>("canvas.codemap-canvas")?.focus();
              }}
            />
          </Suspense>
          {features.zoomHud && hudVisible ? (
            <ZoomHud
              snapshotStore={snapshotStore}
              onZoomIn={zoomIn}
              onZoomOut={zoomOut}
              onRecenter={recenter}
              zoomSpeed={zoomSpeed}
              onZoomSpeedChange={(value) => setZoomSpeed(sanitizeZoomSpeed(value))}
              panSpeed={panSpeed}
              onPanSpeedChange={(value) => setPanSpeed(sanitizePanSpeed(value))}
              scrollMode={scrollMode}
              onOpenSettings={() => setSettingsOpen(true)}
              onHide={() => setHudVisible(false)}
            />
          ) : features.zoomHud ? (
            <button
              type="button"
              className={styles.overlayRestore}
              onClick={() => setHudVisible(true)}
              title="Afficher le HUD de zoom (H)"
            >
              <SlidersIcon size={14} />
              HUD
            </button>
          ) : null}
          {features.legend ? (
            <div className={styles.legendDock}>
              <button
                type="button"
                className={styles.legendToggle}
                onClick={() => setLegendOpen((value) => !value)}
                aria-expanded={legendOpen}
                title="Légende et mode de couleur (L)"
              >
                Légende
              </button>
              {legendOpen ? (
                <MapLegend
                  mode={colorMode}
                  onModeChange={setColorMode}
                  gitStatuses={git.statuses}
                  allowGit={features.git}
                />
              ) : null}
            </div>
          ) : null}
          {features.minimap && minimapVisible ? (
            <Minimap
              layout={layout}
              snapshotStore={snapshotStore}
              onNavigate={navigate}
              onHide={() => setMinimapVisible(false)}
            />
          ) : features.minimap ? (
            <button
              type="button"
              className={styles.overlayRestore + " " + styles.overlayRestoreRight}
              onClick={() => setMinimapVisible(true)}
              title="Afficher la mini-carte (M)"
            >
              <GridIcon size={14} />
              Mini-carte
            </button>
          ) : null}
          {features.mapBadge ? (
            <MapBadge
              store={snapshotStore}
              mode={mode}
              revision={mode === "project" ? (project?.revision ?? null) : null}
            />
          ) : null}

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
          snapshotStore={snapshotStore}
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
          favoriteIds={favoriteIds}
          onToggleFavorite={(id) => setFavoriteIds((current) => toggleFavoriteId(id, current))}
          git={git}
          onOpenGitPath={(path) => {
            const node = [...workspace.displayDataset.byId.values()].find(
              (candidate) => candidate.type === "file" && candidate.path === path,
            );
            if (node) navigateToNode(node.id);
          }}
          onClearSelection={() => {
            engineRef.current?.select(null);
            setActivatedId(null);
            setRevealLine(null);
          }}
          showGit={features.git}
          showCodeIntel={features.codeIntel}
          showNotes={features.notes}
          showFavorites={features.favorites}
          showDiagnostics={features.diagnostics}
          showMetadata={features.metadata}
          showLegend={features.legend}
          showAI={features.aiExplain && mode === "project"}
          onExplainAI={(fileId) => {
            setAiFileId(fileId);
            setAiOpen(true);
            if (observatory.panelOpen) observatory.setPanelOpen(false);
          }}
        />
      </div>

      <ShortcutsDialog
        open={shortcutsOpen}
        scrollMode={scrollMode}
        onClose={() => setShortcutsOpen(false)}
      />

      {observatory.panelOpen ? (
        <Suspense fallback={null}>
          <ObservatoryPanel
            open
            projectName={currentProjectName}
            controller={observatory}
          />
        </Suspense>
      ) : null}

      {features.aiExplain && aiOpen ? (
        <Suspense fallback={null}>
          <AiExplainPanel
            open
            fileId={aiFileId}
            filePath={aiFileNode?.path}
            controller={ai}
            onClose={() => setAiOpen(false)}
          />
        </Suspense>
      ) : null}

      {features.relations && relationsOpen ? (
        <Suspense fallback={null}>
          <RelationsPanel
            open
            controller={relations}
            granularity={relationsGranularity}
            effectiveGranularity={effectiveRelationGranularity}
            filters={relationFilters}
            focusId={relationsFocusId}
            focusName={
              selectedNode?.type === "file" ? selectedNode.path || selectedNode.name : undefined
            }
            canUseRelations={mode === "project" && Boolean(project)}
            onGranularityChange={setRelationsGranularity}
            onFiltersChange={setRelationFilters}
            onNavigate={(id, line) => {
              navigateToNode(id, line);
            }}
            onClose={() => setRelationsOpen(false)}
          />
        </Suspense>
      ) : null}

      <SettingsDialog
        open={settingsOpen}
        features={features}
        onFeatureChange={changeFeature}
        onFeaturePreset={applyFeaturePreset}
        theme={themePreference}
        onThemeChange={setThemePreference}
        codeFont={codeFont}
        codeFontCustom={codeFontCustom}
        codeFontSize={codeFontSize}
        codeLineHeight={codeLineHeight}
        codeLigatures={codeLigatures}
        onCodeFontChange={(value) => setCodeFont(sanitizeCodeFontId(value))}
        onCodeFontCustomChange={setCodeFontCustom}
        onCodeFontSizeChange={(value) => setCodeFontSize(sanitizeCodeFontSize(value))}
        onCodeLineHeightChange={(value) => setCodeLineHeight(sanitizeCodeLineHeight(value))}
        onCodeLigaturesChange={setCodeLigatures}
        zoomSpeed={zoomSpeed}
        panSpeed={panSpeed}
        scrollMode={scrollMode}
        hudVisible={hudVisible}
        minimapVisible={minimapVisible}
        onHudVisibleChange={setHudVisible}
        onMinimapVisibleChange={setMinimapVisible}
        readingScrim={readingScrim}
        onReadingScrimChange={(value) => setReadingScrim(sanitizeReadingScrim(value))}
        onZoomSpeedChange={(value) => setZoomSpeed(sanitizeZoomSpeed(value))}
        onPanSpeedChange={(value) => setPanSpeed(sanitizePanSpeed(value))}
        onScrollModeChange={(value) => setScrollMode(sanitizeScrollMode(value))}
        onReset={resetInteraction}
        onClose={() => setSettingsOpen(false)}
      />

      <CommandPalette
        open={commandOpen}
        dataset={currentDataset}
        favoriteNodes={features.favorites ? favoriteNodes : []}
        recentNodes={features.recent ? recentNodes : []}
        actions={paletteActions}
        onOpenNode={(id) => navigateToNode(id)}
        onClose={() => setCommandOpen(false)}
      />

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

      {perfEnabled ? <PerfHud engine={engine} /> : null}
    </div>
  );
}

function MapBadge(props: {
  readonly store: MapSnapshotStore;
  readonly mode: "demo" | "project";
  readonly revision: number | null;
}): ReactNode {
  const snapshot = useMapSnapshot(props.store);
  return (
    <div className={styles.mapBadge} data-codemap-blur="true">
      <span
        className={
          styles.badgeDot + " " + (props.mode === "project" ? styles.badgeDotReal : "")
        }
      />
      {!snapshot
        ? "Initialisation"
        : snapshot.lod === "far"
          ? snapshot.totalFiles.toLocaleString("fr-FR") + " fichiers · vue d'ensemble"
          : snapshot.visibleFiles.toLocaleString("fr-FR") + " fichiers visibles"}
      {props.revision !== null ? (
        <span className={styles.badgeProject}>révision {props.revision}</span>
      ) : null}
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
