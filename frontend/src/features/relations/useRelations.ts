import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CodeMapDataset,
  ProjectSummary,
  RelationGranularity,
  RelationsGraph,
} from "../../types";
import {
  fetchIndexStatus,
  fetchRelationsNeighborhood,
  fetchRelationsOverview,
} from "../../services/api";

export interface UseRelationsOptions {
  readonly enabled: boolean;
  readonly project: ProjectSummary | null;
  readonly dataset: CodeMapDataset | null;
  readonly focusId: string | null;
  readonly granularity: RelationGranularity;
  readonly maxEdges?: number;
}

export interface RelationsController {
  readonly overview: RelationsGraph | null;
  readonly neighborhood: RelationsGraph | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
}

const MAX_INDEX_RETRIES = 12;
const RETRY_DELAY_MS = 1_500;

/**
 * Loads the bounded relation overview and the focused neighborhood. The
 * backend index builds asynchronously after a project opens, so an empty
 * overview is retried while the index is still working. No polling happens
 * outside the Relations mode.
 */
export function useRelations(options: UseRelationsOptions): RelationsController {
  const { enabled, project, dataset, focusId, granularity } = options;
  const maxEdges = options.maxEdges ?? 800;
  const [overview, setOverview] = useState<RelationsGraph | null>(null);
  const [neighborhood, setNeighborhood] = useState<RelationsGraph | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const retriesRef = useRef(0);

  const projectKey = project ? project.id + ":" + project.revision : "none";
  const datasetKey = dataset
    ? [dataset.source ?? "", dataset.stats.files, dataset.stats.folders].join(":")
    : "none";

  useEffect(() => {
    retriesRef.current = 0;
    setRetryTick(0);
  }, [projectKey, datasetKey, granularity]);

  useEffect(() => {
    if (!enabled || !project) {
      setOverview(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchRelationsOverview(granularity, maxEdges)
      .then((graph) => {
        if (cancelled) return;
        setOverview(graph);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setOverview(null);
        setError(
          cause instanceof Error ? cause.message : "Relations indisponibles pour ce projet.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, project, granularity, maxEdges, datasetKey, reloadToken]);

  useEffect(() => {
    if (!enabled || !project || !focusId) {
      setNeighborhood(null);
      return;
    }
    setNeighborhood(null);
    let cancelled = false;
    fetchRelationsNeighborhood(focusId, "both", 2)
      .then((graph) => {
        if (!cancelled) setNeighborhood(graph);
      })
      .catch(() => {
        if (!cancelled) setNeighborhood(null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, project, focusId, datasetKey, reloadToken]);

  useEffect(() => {
    if (!enabled || !project || error) return;
    if (overview === null || overview.totalEdges > 0) return;
    if (retriesRef.current >= MAX_INDEX_RETRIES) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      retriesRef.current += 1;
      fetchIndexStatus()
        .then((status) => {
          if (cancelled) return;
          if (status.state === "indexing") {
            setRetryTick((value) => value + 1);
            return;
          }
          setReloadToken((value) => value + 1);
        })
        .catch(() => {
          if (!cancelled) setReloadToken((value) => value + 1);
        });
    }, RETRY_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, project, overview, error, reloadToken, retryTick]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  return { overview, neighborhood, loading, error, reload };
}
