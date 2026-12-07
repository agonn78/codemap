import { useEffect, useMemo, useState } from "react";
import type { CodeMapDataset, PageNode, ProjectSummary } from "../../types";
import { searchProject } from "../../services/api";

export interface SearchResult {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly type: "file" | "folder";
  readonly language?: string;
  readonly extension?: string;
}

export interface SearchState {
  readonly query: string;
  readonly extension: string;
  readonly results: readonly SearchResult[];
  readonly loading: boolean;
  readonly open: boolean;
  readonly extensions: readonly string[];
  readonly setQuery: (value: string) => void;
  readonly setExtension: (value: string) => void;
  readonly clear: () => void;
  readonly close: () => void;
}

export function useSearch(dataset: CodeMapDataset | null, project: ProjectSummary | null): SearchState {
  const [query, setQuery] = useState("");
  const [extension, setExtension] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  const extensions = useMemo(() => {
    if (!dataset) return [];
    const values = new Set<string>();
    for (const file of dataset.files) {
      if (file.extension) values.add(file.extension);
    }
    return [...values].sort().slice(0, 30);
  }, [dataset]);

  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setResults([]);
      setLoading(false);
      setOpen(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setOpen(true);
    const timer = window.setTimeout(() => {
      if (project) {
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
      } else if (dataset) {
        setResults(searchLocal(dataset, term, extension, 40));
        setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, extension, project, dataset]);

  return {
    query,
    extension,
    results,
    loading,
    open,
    extensions,
    setQuery: (value) => {
      setQuery(value);
      setOpen(value.trim().length > 0);
    },
    setExtension: (value) => {
      setExtension(value);
      setOpen(query.trim().length > 0);
    },
    clear: () => {
      setQuery("");
      setExtension("");
      setResults([]);
      setOpen(false);
      setLoading(false);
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
