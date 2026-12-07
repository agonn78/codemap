import { useCallback, useEffect, useRef, useState } from "react";
import type { ContentResponse, FileNode } from "../../types";
import { fetchFileContent } from "../../services/api";

export const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;

export interface FileContentState {
  readonly response: ContentResponse | null;
  readonly content: string;
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly error: string | null;
  readonly canLoadMore: boolean;
  readonly loadedBytes: number;
  readonly loadMore: () => void;
  readonly reload: () => void;
}

export function useFileContent(
  file: FileNode | null,
  enabled: boolean,
  projectRevision: number | null,
): FileContentState {
  const [response, setResponse] = useState<ContentResponse | null>(null);
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    requestId.current += 1;
    const current = requestId.current;
    if (!file || !enabled) {
      setResponse(null);
      setContent("");
      setLoading(false);
      setLoadingMore(false);
      setError(null);
      return;
    }
    setResponse(null);
    setContent("");
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    fetchFileContent(file.id, 0)
      .then((next) => {
        if (requestId.current !== current) return;
        setResponse(next);
        setContent(next.binary ? "" : next.content);
        setLoading(false);
      })
      .catch((loadError: unknown) => {
        if (requestId.current !== current) return;
        setLoading(false);
        setError(loadError instanceof Error ? loadError.message : "Lecture impossible.");
      });
  }, [file?.id, file?.modifiedAt, enabled, projectRevision, reloadNonce]);

  const loadMore = useCallback(() => {
    if (!file || !response?.nextOffset || loadingMore) return;
    if (content.length >= MAX_PREVIEW_BYTES) return;
    const current = requestId.current;
    setLoadingMore(true);
    fetchFileContent(file.id, response.nextOffset)
      .then((next) => {
        if (requestId.current !== current) return;
        setResponse(next);
        setContent((previous) => (previous + next.content).slice(0, MAX_PREVIEW_BYTES));
        setLoadingMore(false);
      })
      .catch((loadError: unknown) => {
        if (requestId.current !== current) return;
        setLoadingMore(false);
        setError(loadError instanceof Error ? loadError.message : "Lecture impossible.");
      });
  }, [file, response, content.length, loadingMore]);

  const loadedBytes = content.length;
  const canLoadMore =
    Boolean(response?.truncated && response.nextOffset) &&
    loadedBytes < MAX_PREVIEW_BYTES &&
    !loading &&
    !loadingMore;

  return {
    response,
    content,
    loading,
    loadingMore,
    error,
    canLoadMore,
    loadedBytes,
    loadMore,
    reload: () => setReloadNonce((value) => value + 1),
  };
}
