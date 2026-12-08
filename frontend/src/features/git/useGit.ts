import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  GitCommit,
  GitStatusFile,
  GitStatusResponse,
  GitFileStatus,
} from "../../types";
import { fetchGitCommits, fetchGitStatus } from "../../services/api";

export interface GitState {
  readonly status: GitStatusResponse | null;
  readonly commits: readonly GitCommit[];
  readonly statuses: ReadonlyMap<string, GitFileStatus>;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => void;
}

function toColorStatus(file: GitStatusFile): GitFileStatus {
  switch (file.status) {
    case "conflicted":
      return "conflict";
    case "deleted":
      return "deleted";
    case "added":
      return "added";
    case "renamed":
    case "copied":
    case "typechanged":
      return "renamed";
    case "untracked":
      return "untracked";
    case "modified":
    default:
      return "modified";
  }
}

export function useGit(projectId: string | null, poll = true): GitState {
  const [status, setStatus] = useState<GitStatusResponse | null>(null);
  const [commits, setCommits] = useState<readonly GitCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (!projectId) {
      setStatus(null);
      setCommits([]);
      setError(null);
      return;
    }
    // Closed side panel and non-Git map mode: drop the stale snapshot and stop
    // polling until Git becomes visible again.
    if (!poll) {
      setStatus(null);
      setCommits([]);
      setError(null);
      return;
    }
    let disposed = false;
    const load = (initial: boolean): void => {
      if (initial) setLoading(true);
      fetchGitStatus()
        .then((response) => {
          if (disposed) return;
          setStatus(response);
          setError(null);
        })
        .catch((loadError: unknown) => {
          if (disposed) return;
          setStatus(null);
          setError(loadError instanceof Error ? loadError.message : "Git indisponible.");
        })
        .finally(() => {
          if (!disposed && initial) setLoading(false);
        });
      fetchGitCommits(20)
        .then((response) => {
          if (!disposed) setCommits(response.commits);
        })
        .catch(() => {
          // Git status already carries the visible error.
        });
    };
    load(true);
    const interval = window.setInterval(() => load(false), 12_000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, [projectId, poll, tick]);

  const statuses = useMemo<ReadonlyMap<string, GitFileStatus>>(() => {
    const map = new Map<string, GitFileStatus>();
    for (const file of status?.files ?? []) {
      map.set(file.path, toColorStatus(file));
    }
    return map;
  }, [status]);

  return { status, commits, statuses, loading, error, refresh };
}
