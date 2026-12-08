import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CodeMapDataset,
  PageFileNode,
  ProjectLoadProgress,
  ProjectRef,
  ProjectSummary,
} from "../../types";
import {
  DEFAULT_DEMO_FILES,
  DEFAULT_DEMO_SEED,
  generateDemoDataset,
} from "../demo/generateDemoDataset";
import {
  fetchProjects,
  fetchTreePage,
  openProject,
  pickProjectFolder,
  refreshProject,
  saveProjectExclusions,
} from "../../services/api";
import { buildProjectDataset, mergeFileUpdates } from "./datasetAdapter";
import { loadTreePages } from "./treeLoader";
import { subscribeRealtime } from "../../hooks/useBackendStatus";

const SEED_STEP = 104_729;
const MAX_SEED = 2_147_483_647;
const TREE_PAGE_SIZE = 2_000;
const TREE_PAGE_CONCURRENCY = 4;

export interface DatasetLoadOptions {
  readonly preserveCamera: boolean;
  readonly preserveSelection: boolean;
}

export interface ProjectWorkspaceOptions {
  readonly demoFiles?: number;
}

export interface ProjectWorkspace {
  readonly renderDataset: CodeMapDataset;
  readonly displayDataset: CodeMapDataset;
  readonly mode: "demo" | "project";
  readonly project: ProjectSummary | null;
  readonly projects: readonly ProjectRef[];
  readonly loading: ProjectLoadProgress | null;
  readonly error: string | null;
  readonly loadOptions: DatasetLoadOptions;
  readonly openEpoch: number;
  readonly restoreCameraKey: string | null;
  readonly refreshProjects: () => Promise<void>;
  readonly pickAndOpen: () => Promise<void>;
  readonly openRecent: (projectId: string) => Promise<void>;
  readonly loadDemo: () => void;
  readonly refresh: () => Promise<void>;
  readonly setExclusions: (patterns: readonly string[]) => Promise<void>;
  readonly applyRealtimeEvent: (event: { readonly type: string; readonly payload?: unknown }) => void;
  readonly clearError: () => void;
}

interface LoadTreeOptions {
  readonly preserveCamera: boolean;
  readonly preserveSelection: boolean;
  readonly openEpoch?: number;
}

export function useProjectWorkspace(options: ProjectWorkspaceOptions = {}): ProjectWorkspace {
  const demoFiles = Math.max(1_000, Math.min(500_000, options.demoFiles ?? DEFAULT_DEMO_FILES));
  const [seed, setSeed] = useState(DEFAULT_DEMO_SEED);
  const [renderDataset, setRenderDataset] = useState<CodeMapDataset>(() =>
    generateDemoDataset({ files: demoFiles, seed: DEFAULT_DEMO_SEED }),
  );
  const [displayDataset, setDisplayDataset] = useState<CodeMapDataset>(renderDataset);
  const [mode, setMode] = useState<"demo" | "project">("demo");
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [projects, setProjects] = useState<readonly ProjectRef[]>([]);
  const [loading, setLoading] = useState<ProjectLoadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadOptions, setLoadOptions] = useState<DatasetLoadOptions>({
    preserveCamera: false,
    preserveSelection: false,
  });
  const [openEpoch, setOpenEpoch] = useState(0);
  const projectRef = useRef<ProjectSummary | null>(null);
  const operationRef = useRef(0);
  const lastRevisionRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const bootstrappedRef = useRef(false);
  projectRef.current = project;

  const refreshProjects = useCallback(async () => {
    try {
      const response = await fetchProjects();
      setProjects(response.projects);
    } catch {
      // The backend may be offline; the demo remains usable.
    }
  }, []);

  const loadTree = useCallback(
    async (summary: ProjectSummary, options: LoadTreeOptions): Promise<CodeMapDataset | null> => {
      const operation = ++operationRef.current;
      setLoading({
        phase: options.preserveCamera ? "refresh" : "tree",
        loaded: 0,
        total: Math.max(1, summary.files + summary.folders),
        message: "Lecture de l'arbre…",
      });
      try {
        const result = await loadTreePages(fetchTreePage, {
          pageSize: TREE_PAGE_SIZE,
          concurrency: TREE_PAGE_CONCURRENCY,
          onProgress: (loaded, total) => {
            setLoading({
              phase: options.preserveCamera ? "refresh" : "tree",
              loaded,
              total: Math.max(total, 1),
              message: "Lecture de l'arbre…",
            });
          },
          isCancelled: () => operationRef.current !== operation,
        });
        if (!result || operationRef.current !== operation) return null;
        const dataset = buildProjectDataset(result.nodes, result.project);
        setProject(result.project);
        projectRef.current = result.project;
        setMode("project");
        setRenderDataset(dataset);
        setDisplayDataset(dataset);
        setLoadOptions({
          preserveCamera: options.preserveCamera,
          preserveSelection: options.preserveSelection,
        });
        if (options.openEpoch !== undefined) setOpenEpoch(options.openEpoch);
        lastRevisionRef.current = result.project.revision;
        setLoading(null);
        setError(null);
        void refreshProjects();
        return dataset;
      } catch (loadError) {
        if (operationRef.current !== operation) return null;
        setLoading(null);
        setError(errorMessage(loadError));
        return null;
      }
    },
    [refreshProjects],
  );

  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    fetchProjects()
      .then((response) => {
        setProjects(response.projects);
        if (response.active) {
          void loadTree(response.active, {
            preserveCamera: false,
            preserveSelection: false,
            openEpoch: 1,
          });
        }
      })
      .catch(() => {
        // Demo mode remains available offline.
      });
  }, [loadTree]);

  useEffect(() => {
    return () => {
      operationRef.current += 1;
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, []);

  const openWithToken = useCallback(
    async (token: string) => {
      setError(null);
      setLoading({ phase: "scan", loaded: 0, total: 1, message: "Scan du dossier…" });
      try {
        const response = await openProject(token);
        const nextEpoch = openEpoch + 1;
        await loadTree(response.project, {
          preserveCamera: false,
          preserveSelection: false,
          openEpoch: nextEpoch,
        });
      } catch (openError) {
        setLoading(null);
        setError(errorMessage(openError));
      }
    },
    [loadTree, openEpoch],
  );

  const pickAndOpen = useCallback(async () => {
    setError(null);
    setLoading({ phase: "scan", loaded: 0, total: 1, message: "Sélection du dossier…" });
    try {
      const picked = await pickProjectFolder();
      await openWithToken(picked.token);
    } catch (pickError) {
      setLoading(null);
      const message = errorMessage(pickError);
      setError(message.includes("annulée") ? null : message);
    }
  }, [openWithToken]);

  const openRecent = useCallback(
    async (projectId: string) => {
      setError(null);
      setLoading({ phase: "scan", loaded: 0, total: 1, message: "Ouverture du projet…" });
      try {
        const response = await openProject(undefined, projectId);
        await loadTree(response.project, {
          preserveCamera: false,
          preserveSelection: false,
          openEpoch: openEpoch + 1,
        });
      } catch (openError) {
        setLoading(null);
        setError(errorMessage(openError));
      }
    },
    [loadTree, openEpoch],
  );

  const loadDemo = useCallback(() => {
    operationRef.current += 1;
    const nextSeed = (seed + SEED_STEP) % MAX_SEED;
    const dataset = generateDemoDataset({ files: demoFiles, seed: nextSeed });
    setSeed(nextSeed);
    setRenderDataset(dataset);
    setDisplayDataset(dataset);
    setProject(null);
    projectRef.current = null;
    setMode("demo");
    setLoading(null);
    setError(null);
    setLoadOptions({ preserveCamera: false, preserveSelection: false });
    setOpenEpoch((value) => value + 1);
  }, [seed, demoFiles]);

  const refresh = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return;
    setError(null);
    setLoading({ phase: "refresh", loaded: 0, total: 1, message: "Réconciliation du dossier…" });
    try {
      const response = await refreshProject();
      await loadTree(response.project, { preserveCamera: true, preserveSelection: true });
    } catch (refreshError) {
      setLoading(null);
      setError(errorMessage(refreshError));
    }
  }, [loadTree]);

  const setExclusions = useCallback(
    async (patterns: readonly string[]) => {
      const current = projectRef.current;
      if (!current) return;
      setError(null);
      setLoading({ phase: "refresh", loaded: 0, total: 1, message: "Application des exclusions…" });
      try {
        const response = await saveProjectExclusions(current.id, patterns);
        await loadTree(response.project, { preserveCamera: true, preserveSelection: true });
      } catch (saveError) {
        setLoading(null);
        setError(errorMessage(saveError));
      }
    },
    [loadTree],
  );

  const applyRealtimeEvent = useCallback(
    (event: { readonly type: string; readonly payload?: unknown }) => {
      const payload = event.payload as
        | {
            id?: string;
            projectId?: string;
            revision?: number;
            nodes?: PageFileNode[];
            files?: number;
            folders?: number;
            totalBytes?: number;
            message?: string;
          }
        | undefined;
      const current = projectRef.current;
      if (event.type === "project.files.updated") {
        if (!current || payload?.projectId !== current.id || !payload.nodes) return;
        setDisplayDataset((dataset) => {
          if (dataset.source !== "project" || dataset.projectId !== current.id) return dataset;
          return mergeFileUpdates(dataset, payload.nodes ?? [], payload.revision ?? dataset.revision ?? 0);
        });
        return;
      }
      if (event.type === "project.refreshing") {
        if (!current || payload?.projectId !== current.id) return;
        setLoading({ phase: "refresh", loaded: 0, total: 1, message: "Changements détectés…" });
        return;
      }
      if (event.type === "project.refreshed") {
        const refreshedId = payload?.id ?? payload?.projectId;
        if (!current || refreshedId !== current.id) return;
        const revision = payload?.revision ?? 0;
        if (revision <= lastRevisionRef.current) return;
        if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = window.setTimeout(() => {
          refreshTimerRef.current = null;
          const active = projectRef.current;
          if (!active) return;
          void loadTree(active, { preserveCamera: true, preserveSelection: true });
        }, 250);
        return;
      }
      if (event.type === "project.error" || event.type === "project.watch_error") {
        if (!current || payload?.projectId !== current.id) return;
        setLoading(null);
        setError(payload.message ?? "Erreur de surveillance du dossier.");
      }
    },
    [loadTree],
  );

  useEffect(() => {
    return subscribeRealtime((event) => applyRealtimeEvent(event));
  }, [applyRealtimeEvent]);

  return {
    renderDataset,
    displayDataset,
    mode,
    project,
    projects,
    loading,
    error,
    loadOptions,
    openEpoch,
    restoreCameraKey: project ? "ui.camera." + project.id : null,
    refreshProjects,
    pickAndOpen,
    openRecent,
    loadDemo,
    refresh,
    setExclusions,
    applyRealtimeEvent,
    clearError: () => setError(null),
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Une erreur locale est survenue.";
}
