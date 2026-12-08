import { useCallback, useEffect, useRef, useState } from "react";
import type { CodeMapDataset, FileNode, ProjectSummary } from "../../types";
import { fetchFileContent, fetchGitDiff } from "../../services/api";
import { subscribeRealtime, type RealtimeEvent } from "../../hooks/useBackendStatus";
import {
  AGENT_COLORS,
  type LiveEvent,
  type ObservatoryAgent,
  type ObservatorySession,
} from "./types";

const EVENT_BYTES = 256 * 1024;
const PATCH_BYTES = 96 * 1024;
const MAX_EVENTS = 200;
const MAX_CACHE_FILES = 200;
const MAX_AGENTS = 8;

interface CachedContent {
  readonly text: string;
  readonly truncated: boolean;
}

interface ObservatoryPulse {
  readonly fileId: string;
  readonly color: string;
  readonly nonce: number;
}

export interface UseObservatoryOptions {
  readonly project: ProjectSummary | null;
  readonly dataset: CodeMapDataset | null;
}

export interface ObservatoryController {
  readonly session: ObservatorySession | null;
  readonly panelOpen: boolean;
  readonly events: readonly LiveEvent[];
  readonly cursor: number;
  readonly paused: boolean;
  readonly playing: boolean;
  readonly selectedEvent: LiveEvent | null;
  readonly pulse: ObservatoryPulse | null;
  readonly newEvents: number;
  readonly canLive: boolean;
  startSession: (name: string, color: string) => void;
  stopSession: () => void;
  addAgent: (name: string, color: string) => void;
  selectAgent: (id: string) => void;
  togglePanel: () => void;
  setPanelOpen: (open: boolean) => void;
  pause: () => void;
  goLive: () => void;
  play: () => void;
  step: (delta: number) => void;
  selectEvent: (index: number) => void;
}

export function useObservatory(options: UseObservatoryOptions): ObservatoryController {
  const { project, dataset } = options;
  const [session, setSession] = useState<ObservatorySession | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [paused, setPaused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pulse, setPulse] = useState<ObservatoryPulse | null>(null);

  const sessionRef = useRef<ObservatorySession | null>(null);
  const datasetRef = useRef<CodeMapDataset | null>(dataset);
  const previousDatasetRef = useRef<CodeMapDataset | null>(dataset);
  const pausedRef = useRef(false);
  const eventsRef = useRef<readonly LiveEvent[]>([]);
  const cursorRef = useRef(-1);
  const structuralPendingRef = useRef(false);
  const eventSeqRef = useRef(0);
  const agentSeqRef = useRef(0);
  const sessionSeqRef = useRef(0);
  const lastPulseIdRef = useRef("");
  const cacheRef = useRef(new Map<string, CachedContent>());
  const chainsRef = useRef(new Map<string, Promise<void>>());
  const baselineIdsRef = useRef(new Set<string>());
  const createdIdsRef = useRef(new Set<string>());

  sessionRef.current = session;
  datasetRef.current = dataset;
  pausedRef.current = paused;
  eventsRef.current = events;
  cursorRef.current = cursor;

  const recordEvent = useCallback((event: LiveEvent, sessionId: string): void => {
    if (sessionRef.current?.id !== sessionId) return;
    setEvents((current) => {
      const next = [...current, event];
      return next.length > MAX_EVENTS ? next.slice(next.length - MAX_EVENTS) : next;
    });
  }, []);

  const rememberContent = useCallback((fileId: string, content: CachedContent): void => {
    const cache = cacheRef.current;
    cache.set(fileId, content);
    if (cache.size > MAX_CACHE_FILES) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
  }, []);

  const agentFor = useCallback((current: ObservatorySession): ObservatoryAgent => {
    return (
      current.agents.find((agent) => agent.id === current.activeAgentId) ??
      current.agents[0] ?? {
        id: "agent-manual",
        name: "Agent manuel",
        color: AGENT_COLORS[0],
      }
    );
  }, []);

  const captureNow = useCallback(
    async (
      node: Pick<FileNode, "id" | "name" | "path">,
      kind: "modified" | "created",
      sessionId: string,
      agent: ObservatoryAgent,
    ): Promise<void> => {
      let response;
      try {
        response = await fetchFileContent(node.id, 0, EVENT_BYTES);
      } catch {
        return;
      }
      if (sessionRef.current?.id !== sessionId || response.binary) return;
      // CodeMirror's line diff and truncation helpers are loaded on the first
      // real change so they never inflate the initial application bundle.
      const { countPatchLines, lineDiffStats, truncateDocument } = await import(
        "./lineDiff"
      );
      const after = response.content;
      const truncated = response.truncated === true || after.length >= EVENT_BYTES;
      const cached = cacheRef.current.get(node.id);
      const seq = ++eventSeqRef.current;
      const base = {
        id: "evt_" + seq,
        seq,
        at: Date.now(),
        agentId: agent.id,
        agentName: agent.name,
        agentColor: agent.color,
        fileId: node.id,
        name: node.name,
        path: node.path,
        truncated,
      } satisfies Omit<LiveEvent, "kind" | "before" | "after" | "patch" | "added" | "deleted">;

      if (cached && cached.text === after && cached.truncated === truncated) return;

      if (kind === "created") {
        const stats = lineDiffStats("", after);
        rememberContent(node.id, { text: after, truncated });
        recordEvent(
          {
            ...base,
            kind: "created",
            before: "",
            after,
            patch: null,
            added: stats.added,
            deleted: 0,
          },
          sessionId,
        );
        return;
      }

      if (cached) {
        const stats = lineDiffStats(cached.text, after);
        rememberContent(node.id, { text: after, truncated });
        recordEvent(
          {
            ...base,
            kind: "modified",
            before: cached.text,
            after,
            patch: null,
            added: stats.added,
            deleted: stats.deleted,
          },
          sessionId,
        );
        return;
      }

      // First sighting: use Git's working-tree diff when possible, otherwise
      // record a baseline and let the next save produce a precise diff.
      let patch: string | null = null;
      try {
        const diff = await fetchGitDiff(node.path);
        const text = [diff.unstaged.text, diff.staged.text].filter(Boolean).join("\n");
        if (text.trim()) patch = text;
      } catch {
        // Non-Git projects still get baselines and incremental diffs.
      }
      rememberContent(node.id, { text: after, truncated });
      if (patch) {
        const limits = countPatchLines(patch);
        const safe = truncateDocument(patch, PATCH_BYTES);
        recordEvent(
          {
            ...base,
            kind: "modified",
            before: null,
            after: null,
            patch: safe.text,
            added: limits.added,
            deleted: limits.deleted,
            truncated: truncated || safe.truncated,
          },
          sessionId,
        );
      } else {
        recordEvent(
          {
            ...base,
            kind: "baseline",
            before: null,
            after,
            patch: null,
            added: 0,
            deleted: 0,
          },
          sessionId,
        );
      }
    },
    [recordEvent, rememberContent],
  );

  const enqueueCapture = useCallback(
    (node: Pick<FileNode, "id" | "name" | "path">, kind: "modified" | "created"): void => {
      const current = sessionRef.current;
      if (!current) return;
      const sessionId = current.id;
      const agent = agentFor(current);
      const isNew =
        !baselineIdsRef.current.has(node.id) && !createdIdsRef.current.has(node.id);
      const actualKind = kind === "modified" && isNew ? "created" : kind;
      if (actualKind === "created") createdIdsRef.current.add(node.id);
      const previous = chainsRef.current.get(node.id) ?? Promise.resolve();
      const next = previous
        .then(() => captureNow(node, actualKind, sessionId, agent))
        .catch(() => undefined)
        .finally(() => {
          if (chainsRef.current.get(node.id) === next) chainsRef.current.delete(node.id);
        });
      chainsRef.current.set(node.id, next);
    },
    [agentFor, captureNow],
  );

  const recordDeleted = useCallback(
    async (file: FileNode): Promise<void> => {
      const current = sessionRef.current;
      if (!current) return;
      const agent = agentFor(current);
      const cached = cacheRef.current.get(file.id);
      const { lineDiffStats } = await import("./lineDiff");
      const seq = ++eventSeqRef.current;
      const stats = cached ? lineDiffStats(cached.text, "") : null;
      recordEvent(
        {
          id: "evt_" + seq,
          seq,
          at: Date.now(),
          agentId: agent.id,
          agentName: agent.name,
          agentColor: agent.color,
          fileId: file.id,
          name: file.name,
          path: file.path,
          kind: "deleted",
          before: cached?.text ?? null,
          after: "",
          patch: null,
          added: 0,
          deleted: stats?.deleted ?? 0,
          truncated: cached?.truncated ?? false,
        },
        current.id,
      );
      cacheRef.current.delete(file.id);
      baselineIdsRef.current.delete(file.id);
      createdIdsRef.current.delete(file.id);
    },
    [agentFor, recordEvent],
  );

  const handleRealtimeEvent = useCallback(
    (event: RealtimeEvent): void => {
      const current = sessionRef.current;
      if (!current) return;
      const payload = event.payload as
        | {
            projectId?: string;
            nodes?: Array<{
              id?: string;
              type?: string;
              name?: string;
              path?: string;
              size?: number;
              modifiedAt?: string;
            }>;
            id?: string;
          }
        | undefined;
      if (payload?.projectId && payload.projectId !== current.projectId) return;
      if (event.type === "project.files.updated") {
        for (const node of payload?.nodes ?? []) {
          if (node.type !== "file" || !node.id || !node.path) continue;
          enqueueCapture(
            {
              id: node.id,
              name: node.name ?? node.path.split("/").pop() ?? node.path,
              path: node.path,
            },
            "modified",
          );
        }
        return;
      }
      if (event.type === "project.refreshed") {
        if (payload?.id && payload.id !== current.projectId) return;
        structuralPendingRef.current = true;
      }
    },
    [enqueueCapture],
  );

  useEffect(() => subscribeRealtime(handleRealtimeEvent), [handleRealtimeEvent]);

  useEffect(() => {
    const previous = previousDatasetRef.current;
    previousDatasetRef.current = dataset;
    if (!previous || !dataset || previous.projectId !== dataset.projectId) return;
    const countsChanged =
      previous.stats.files !== dataset.stats.files ||
      previous.stats.folders !== dataset.stats.folders;
    if ((!structuralPendingRef.current && !countsChanged) || !sessionRef.current) return;
    structuralPendingRef.current = false;
    const previousIds = new Set(previous.files.map((file) => file.id));
    const nextIds = new Set(dataset.files.map((file) => file.id));
    for (const file of dataset.files) {
      if (!previousIds.has(file.id)) enqueueCapture(file, "created");
    }
    for (const file of previous.files) {
      if (!nextIds.has(file.id)) void recordDeleted(file);
    }
  }, [dataset, enqueueCapture, recordDeleted]);

  useEffect(() => {
    if (!session) return;
    if (project?.id !== session.projectId) {
      setSession(null);
      setEvents([]);
      setCursor(-1);
      setPaused(false);
      setPlaying(false);
    }
  }, [project?.id, session]);

  useEffect(() => {
    if (!paused && !playing && session) setCursor(events.length - 1);
  }, [events.length, paused, playing, session]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setCursor((current) => {
        const last = eventsRef.current.length - 1;
        if (last < 0) return -1;
        return Math.min(last, current + 1);
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    if (playing && events.length > 0 && cursor >= events.length - 1) setPlaying(false);
  }, [playing, cursor, events.length]);

  useEffect(() => {
    const selected = events[cursor];
    if (!selected || lastPulseIdRef.current === selected.id) return;
    lastPulseIdRef.current = selected.id;
    setPulse({
      fileId: selected.fileId,
      color: selected.agentColor,
      nonce: Date.now(),
    });
  }, [cursor, events]);

  const startSession = useCallback(
    (name: string, color: string) => {
      if (!project || dataset?.source !== "project") return;
      const agent: ObservatoryAgent = {
        id: "agent_" + (++agentSeqRef.current),
        name: name.trim() || "Agent manuel",
        color,
      };
      const next: ObservatorySession = {
        id: "session_" + (++sessionSeqRef.current),
        projectId: project.id,
        startedAt: Date.now(),
        agents: [agent],
        activeAgentId: agent.id,
      };
      eventSeqRef.current = 0;
      lastPulseIdRef.current = "";
      cacheRef.current.clear();
      chainsRef.current.clear();
      baselineIdsRef.current = new Set(dataset.files.map((file) => file.id));
      createdIdsRef.current.clear();
      previousDatasetRef.current = dataset;
      structuralPendingRef.current = false;
      setSession(next);
      setEvents([]);
      setCursor(-1);
      setPaused(false);
      setPlaying(false);
      setPulse(null);
      setPanelOpen(true);
    },
    [project, dataset],
  );

  const stopSession = useCallback(() => {
    setSession(null);
    setEvents([]);
    setCursor(-1);
    setPaused(false);
    setPlaying(false);
    setPulse(null);
    lastPulseIdRef.current = "";
  }, []);

  const addAgent = useCallback((name: string, color: string) => {
    setSession((current) => {
      if (!current || current.agents.length >= MAX_AGENTS) return current;
      const agent: ObservatoryAgent = {
        id: "agent_" + (++agentSeqRef.current),
        name: name.trim() || "Agent " + (current.agents.length + 1),
        color,
      };
      return {
        ...current,
        agents: [...current.agents, agent],
        activeAgentId: agent.id,
      };
    });
  }, []);

  const selectAgent = useCallback((id: string) => {
    setSession((current) => (current ? { ...current, activeAgentId: id } : current));
  }, []);

  const pause = useCallback(() => {
    setPaused(true);
    setPlaying(false);
  }, []);

  const goLive = useCallback(() => {
    setPaused(false);
    setPlaying(false);
    setCursor(eventsRef.current.length - 1);
  }, []);

  const play = useCallback(() => {
    if (eventsRef.current.length === 0) return;
    setPaused(true);
    setPlaying(true);
    setCursor((current) => {
      if (current < 0 || current >= eventsRef.current.length - 1) return 0;
      return current;
    });
  }, []);

  const step = useCallback((delta: number) => {
    setPaused(true);
    setPlaying(false);
    setCursor((current) => {
      const last = eventsRef.current.length - 1;
      if (last < 0) return -1;
      const base = current < 0 ? 0 : current;
      return Math.max(0, Math.min(last, base + delta));
    });
  }, []);

  const selectEvent = useCallback((index: number) => {
    setPaused(true);
    setPlaying(false);
    setCursor(() => {
      const last = eventsRef.current.length - 1;
      if (last < 0) return -1;
      return Math.max(0, Math.min(last, index));
    });
  }, []);

  const selectedEvent = cursor >= 0 ? events[cursor] ?? null : null;
  const newEvents = paused ? Math.max(0, events.length - (cursor + 1)) : 0;

  return {
    session,
    panelOpen,
    events,
    cursor,
    paused,
    playing,
    selectedEvent,
    pulse,
    newEvents,
    canLive: Boolean(project && dataset?.source === "project"),
    startSession,
    stopSession,
    addAgent,
    selectAgent,
    togglePanel: () => setPanelOpen((open) => !open),
    setPanelOpen,
    pause,
    goLive,
    play,
    step,
    selectEvent,
  };
}