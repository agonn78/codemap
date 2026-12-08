import { useCallback, useEffect, useRef, useState } from "react";
import type { AIDone, AIMeta, AISettings, AIStatus } from "../../types";
import {
  cancelAIModelDownload,
  clearAICache,
  deleteAIModel,
  downloadAIModel,
  fetchAIStatus,
  saveAISettings,
  startAIEngine,
  stopAIEngine,
  streamAIExplanation,
} from "../../services/api";

export interface UseAIOptions {
  readonly open: boolean;
  readonly fileId: string | null;
  readonly featureEnabled: boolean;
}

export interface AIController {
  readonly status: AIStatus | null;
  readonly statusLoading: boolean;
  readonly statusError: string | null;
  readonly error: string | null;
  readonly meta: AIMeta | null;
  readonly text: string;
  readonly done: AIDone | null;
  readonly streaming: boolean;
  readonly saving: boolean;
  readonly isReady: boolean;
  readonly explain: (force?: boolean) => Promise<void>;
  readonly cancel: () => void;
  readonly refreshStatus: () => Promise<void>;
  readonly downloadModel: () => Promise<void>;
  readonly cancelDownload: () => Promise<void>;
  readonly deleteModel: () => Promise<void>;
  readonly startEngine: () => Promise<void>;
  readonly stopEngine: () => Promise<void>;
  readonly saveSettings: (settings: AISettings) => Promise<void>;
  readonly clearCache: () => Promise<void>;
}

export function isAIReady(status: AIStatus | null): boolean {
  return Boolean(status && status.engine.available && status.model.present);
}

/**
 * Owns AI status polling and the explanation stream. Status polling only runs
 * while the panel is open; the backend keeps a download alive if the panel is
 * closed, and a later open resumes progress reporting.
 */
export function useAI(options: UseAIOptions): AIController {
  const [status, setStatus] = useState<AIStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<AIMeta | null>(null);
  const [text, setText] = useState("");
  const [done, setDone] = useState<AIDone | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [saving, setSaving] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const statusBusyRef = useRef(false);
  const autoRef = useRef<string | null>(null);

  const refreshStatus = useCallback(async () => {
    if (statusBusyRef.current) return;
    statusBusyRef.current = true;
    setStatusLoading(true);
    try {
      const next = await fetchAIStatus();
      setStatus(next);
      setStatusError(null);
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : "État IA indisponible.");
    } finally {
      statusBusyRef.current = false;
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!options.open) return;
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 1_500);
    return () => window.clearInterval(timer);
  }, [options.open, refreshStatus]);

  useEffect(() => {
    if (options.open) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    autoRef.current = null;
  }, [options.open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const explain = useCallback(
    async (force = false) => {
      const fileId = options.fileId;
      if (!fileId) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      setError(null);
      setMeta(null);
      setText("");
      setDone(null);
      try {
        await streamAIExplanation(
          fileId,
          force,
          {
            onMeta: (next) => setMeta(next),
            onToken: (chunk) => setText((current) => current + chunk),
            onDone: (next) => setDone(next),
          },
          controller.signal,
        );
        void refreshStatus();
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Analyse IA impossible.");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setStreaming(false);
        }
      }
    },
    [options.fileId, refreshStatus],
  );

  useEffect(() => {
    if (!options.open || !options.fileId || !options.featureEnabled) return;
    if (!isAIReady(status)) return;
    if (autoRef.current === options.fileId) return;
    autoRef.current = options.fileId;
    void explain(false);
  }, [options.open, options.fileId, options.featureEnabled, status, explain]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }, []);

  const runAction = useCallback(
    async (action: () => Promise<unknown>, after?: () => Promise<void>) => {
      setError(null);
      try {
        await action();
        if (after) await after();
        else await refreshStatus();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Action IA impossible.");
      }
    },
    [refreshStatus],
  );

  const downloadModel = useCallback(
    () => runAction(() => downloadAIModel()),
    [runAction],
  );
  const cancelDownload = useCallback(
    () => runAction(() => cancelAIModelDownload()),
    [runAction],
  );
  const deleteModel = useCallback(
    () => runAction(() => deleteAIModel()),
    [runAction],
  );

  const startEngine = useCallback(async () => {
    setError(null);
    try {
      const next = await startAIEngine();
      setStatus(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Démarrage IA impossible.");
      await refreshStatus();
    }
  }, [refreshStatus]);

  const stopEngine = useCallback(async () => {
    setError(null);
    try {
      const next = await stopAIEngine();
      setStatus(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Arrêt IA impossible.");
    }
  }, []);

  const saveSettings = useCallback(
    async (settings: AISettings) => {
      setSaving(true);
      setError(null);
      try {
        const saved = await saveAISettings(settings);
        setStatus((current) => (current ? { ...current, settings: saved } : current));
        await refreshStatus();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Enregistrement impossible.");
      } finally {
        setSaving(false);
      }
    },
    [refreshStatus],
  );

  const clearCache = useCallback(
    () => runAction(() => clearAICache()),
    [runAction],
  );

  return {
    status, statusLoading, statusError, error, meta, text, done, streaming, saving,
    isReady: isAIReady(status),
    explain, cancel, refreshStatus, downloadModel, cancelDownload, deleteModel,
    startEngine, stopEngine, saveSettings, clearCache,
  };
}
