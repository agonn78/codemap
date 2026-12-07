import { useEffect, useMemo, useState } from "react";
import type {
  CodeMapDataset,
  IndexStatus,
  PageNode,
  ProjectSummary,
} from "../../types";
import { fetchIndexStatus, searchContent, searchProject } from "../../services/api";

export type SearchScope = "name" | "content";

export interface SearchResult {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly type: "file" | "folder";
  readonly language?: string;
  readonly extension?: string;
  readonly snippet?: string;
  readonly line?: number;
  readonly score?: number;
}

export interface SearchState {
  readonly query: string;
  readonly extension: string;
  readonly scope: SearchScope;
  readonly regex: boolean;
  readonly results: readonly SearchResult[];
  readonly loading: boolean;
  readonly open: boolean;
  readonly extensions: readonly string[];
  readonly indexStatus: IndexStatus | null;
  readonly notice: string | null;
  readonly setQuery: (value: string) => void;
  readonly setExtension: (value: string) => void;
  readonly setScope: (value: SearchScope) => void;
  readonly setRegex: (value: boolean) => void;
  readonly clear: () => void;
  readonly close: () => void;
}

export function useSearch(dataset: CodeMapDataset | null, project: ProjectSummary | null): SearchState {
  const [query, setQuery] = useState("");
  const [extension, setExtension] = useState("");
  const [scope, setScopeState] = useState<SearchScope>("name");
  const [regex, setRegexState] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [indexStatus, setIndexStatus] = useState<IndexStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const extensions = useMemo(() => {
    if (!dataset) return [];
    const values = new Set<string>();
    for (const file of dataset.files) {
      if (file.extension) values.add(file.extension);
    }
    return [...values].sort().slice(0, 30);
  }, [dataset]);

  useEffect(() => {
    if (!project || scope !== "content") {
      setIndexStatus(null);
      return;
    }
    let cancelled = false;
    const load = (): void => {
      fetchIndexStatus()
        .then((status) => {
          if (!cancelled) setIndexStatus(status);
        })
        .catch(() => {
          if (!cancelled) setIndexStatus({ projectId: project.id, state: "unavailable", indexed: 0, total: 0, skipped: 0, bytes: 0 });
        });
    };
    load();
    const interval = window.setInterval(load, 2_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [project?.id, scope]);

  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setResults([]);
      setLoading(false);
      setOpen(false);
      setNotice(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setOpen(true);
    setNotice(null);
    const timer = window.setTimeout(() => {
      if (project) {
        if (scope === "content") {
          searchContent(term, extension, { regex, limit: 40 })
            .then((response) => {
              if (cancelled) return;
              setResults(response.results.map(toContentResult));
              setIndexStatus(response.index);
              setNotice(
                response.index.state === "indexing"
                  ? "Indexation en cours : résultats partiels."
                  : response.truncated
                    ? "Recherche partielle : limite de sécurité atteinte."
                    : null,
              );
              setLoading(false);
            })
            .catch((error: unknown) => {
              if (cancelled) return;
              setResults([]);
              setLoading(false);
              setNotice(error instanceof Error ? error.message : "Recherche indisponible.");
            });
        } else {
          searchProject(term, extension, 40)
            .then((response) => {
              if (cancelled) return;
              setResults(response.results.map(toSearchResult));
              setLoading(false);
            })
            .catch(() => {
              if (cancelled) return;
              setResults([]);
              setLoading(false);
            });
        }
      } else if (dataset) {
        if (scope === "content") {
          setResults([]);
          setLoading(false);
          setNotice("La recherche dans le contenu nécessite un projet réel.");
        } else {
          setResults(searchLocal(dataset, term, extension, 40));
          setLoading(false);
        }
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, extension, scope, regex, project?.id, dataset]);

  return {
    query,
    extension,
    scope,
    regex,
    results,
    loading,
    open,
    extensions,
    indexStatus,
    notice,
    setQuery: (value) => {
      setQuery(value);
      setOpen(value.trim().length > 0);
    },
    setExtension: (value) => {
      setExtension(value);
      setOpen(query.trim().length > 0);
    },
    setScope: (value) => {
      setScopeState(value);
      setOpen(query.trim().length > 0);
    },
    setRegex: (value) => {
      setRegexState(value);
      setOpen(query.trim().length > 0);
    },
    clear: () => {
      setQuery("");
      setExtension("");
      setResults([]);
      setOpen(false);
      setLoading(false);
      setNotice(null);
    },
    close: () => setOpen(false),
  };
}

function toSearchResult(node: PageNode): SearchResult {
  return {
    id: node.id,
    name: node.name,
    path: node.path,
    type: node.type,
    language: node.type === "file" ? node.language : undefined,
    extension: node.type === "file" ? node.extension : undefined,
  };
}

function toContentResult(hit: {
  readonly file: PageNode;
  readonly snippet: string;
  readonly line: number;
  readonly score: number;
}): SearchResult {
  return {
    id: hit.file.id,
    name: hit.file.name,
    path: hit.file.path,
    type: "file",
    language: hit.file.type === "file" ? hit.file.language : undefined,
    extension: hit.file.type === "file" ? hit.file.extension : undefined,
    snippet: hit.snippet,
    line: hit.line,
    score: hit.score,
  };
}

export function searchLocal(
  dataset: CodeMapDataset,
  query: string,
  extension: string,
  limit: number,
): SearchResult[] {
  const lower = query.toLowerCase();
  const results: SearchResult[] = [];
  for (const node of dataset.byId.values()) {
    if (node.type === "folder" && node.path === "") continue;
    if (extension && (node.type !== "file" || node.extension !== extension)) continue;
    if (!node.name.toLowerCase().includes(lower) && !node.path.toLowerCase().includes(lower)) continue;
    results.push({
      id: node.id,
      name: node.name,
      path: node.path,
      type: node.type,
      language: node.type === "file" ? node.language : undefined,
      extension: node.type === "file" ? node.extension : undefined,
    });
    if (results.length >= limit) break;
  }
  return results.sort((a, b) => {
    const aExact = a.name.toLowerCase() === lower ? 0 : a.name.toLowerCase().startsWith(lower) ? 1 : 2;
    const bExact = b.name.toLowerCase() === lower ? 0 : b.name.toLowerCase().startsWith(lower) ? 1 : 2;
    if (aExact !== bExact) return aExact - bExact;
    return a.path.localeCompare(b.path);
  });
}
