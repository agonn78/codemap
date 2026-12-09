import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SearchResult, SearchState } from "../features/search/useSearch";
import { SEARCH_STEP_EVENT } from "../features/search/searchEvents";
import { MOD_LABEL } from "../utils/platform";
import { FileIcon, FolderIcon, SearchIcon } from "./icons";
import styles from "./SearchBar.module.css";

export interface SearchBarProps {
  readonly search: SearchState;
  readonly onSelect: (result: SearchResult) => void;
}

export function SearchBar(props: SearchBarProps): ReactNode {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const { search } = props;

  useEffect(() => {
    setActiveIndex(0);
  }, [search.results]);

  useEffect(() => {
    const onStep = (event: Event): void => {
      const step = (event as CustomEvent<number>).detail === -1 ? -1 : 1;
      setActiveIndex((index) => {
        if (search.results.length === 0) return 0;
        return Math.min(search.results.length - 1, Math.max(0, index + step));
      });
    };
    window.addEventListener(SEARCH_STEP_EVENT, onStep);
    return () => window.removeEventListener(SEARCH_STEP_EVENT, onStep);
  }, [search.results.length]);

  useEffect(() => {
    const active = rootRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, search.results]);

  useEffect(() => {
    if (!search.open) return;
    const handlePointerDown = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        search.close();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [search.open, search]);

  const choose = (result: SearchResult): void => {
    props.onSelect(result);
    search.clear();
  };

  return (
    <div className={styles.wrap} ref={rootRef}>
      <div className={styles.field}>
        <SearchIcon size={14} className={styles.icon} />
        <input
          className={styles.input}
          id="global-search-input"
          type="search"
          title={"Rechercher (" + MOD_LABEL + "+F)"}
          value={search.query}
          placeholder={
            search.scope === "content"
              ? "Rechercher dans le contenu…"
              : "Rechercher un fichier ou dossier…"
          }
          aria-label="Rechercher un fichier ou un dossier"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => search.setQuery(event.target.value)}
          onFocus={() => {
            if (search.query.trim()) search.setQuery(search.query);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActiveIndex((index) => Math.min(search.results.length - 1, index + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter") {
              const result = search.results[activeIndex];
              if (result) {
                event.preventDefault();
                choose(result);
              }
            } else if (event.key === "Escape") {
              search.close();
            }
          }}
        />
        <select
          className={styles.scope}
          value={search.scope}
          aria-label="Portée de la recherche"
          onChange={(event) => search.setScope(event.target.value as "name" | "content")}
        >
          <option value="name">Noms</option>
          <option value="content">Contenu</option>
        </select>
        {search.scope === "content" ? (
          <button
            type="button"
            className={styles.regex + (search.regex ? " " + styles.regexActive : "")}
            aria-pressed={search.regex}
            title="Expression régulière"
            onClick={() => search.setRegex(!search.regex)}
          >
            .*
          </button>
        ) : null}
        <select
          className={styles.ext}
          value={search.extension}
          aria-label="Filtrer par extension"
          onChange={(event) => search.setExtension(event.target.value)}
        >
          <option value="">Toutes extensions</option>
          {search.extensions.map((extension) => (
            <option key={extension} value={extension}>
              {extension}
            </option>
          ))}
        </select>
      </div>

      {search.open && search.query.trim() ? (
        <div
          className={styles.results}
          data-codemap-blur="true"
          role="listbox"
          aria-label="Résultats de recherche"
        >
          <div className={styles.resultsHead}>
            <span>{search.scope === "content" ? "Recherche de contenu" : "Recherche de noms"}</span>
            {search.scope === "content" && search.indexStatus ? (
              <span className={styles.indexState}>
                {indexLabel(search.indexStatus)}
              </span>
            ) : null}
          </div>
          {search.loading ? <div className={styles.state}>Recherche…</div> : null}
          {search.notice ? <div className={styles.notice}>{search.notice}</div> : null}
          {!search.loading && search.results.length === 0 ? (
            <div className={styles.state}>Aucun résultat.</div>
          ) : null}
          {search.results.map((result, index) => (
            <button
              key={result.id}
              type="button"
              className={styles.result + (index === activeIndex ? " " + styles.active : "")}
              role="option"
              aria-selected={index === activeIndex}
              onClick={() => choose(result)}
              onMouseEnter={() => setActiveIndex(index)}
            >
              <span className={styles.resultIcon}>
                {result.type === "folder" ? <FolderIcon size={14} /> : <FileIcon size={14} />}
              </span>
              <span className={styles.resultText}>
                <span className={styles.resultName}>{result.name}</span>
                <span className={styles.resultPath}>{result.path}</span>
                {result.snippet ? (
                  <span className={styles.snippet}>{renderSnippet(result.snippet)}</span>
                ) : null}
              </span>
              {result.line ? <span className={styles.line}>L{result.line}</span> : null}
              {result.extension ? <span className={styles.resultExt}>{result.extension}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function renderSnippet(snippet: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  while (cursor < snippet.length) {
    const start = snippet.indexOf("[[", cursor);
    if (start < 0) {
      parts.push(snippet.slice(cursor));
      break;
    }
    const end = snippet.indexOf("]]", start + 2);
    if (end < 0) {
      parts.push(snippet.slice(cursor));
      break;
    }
    if (start > cursor) parts.push(snippet.slice(cursor, start));
    parts.push(<mark key={key++}>{snippet.slice(start + 2, end)}</mark>);
    cursor = end + 2;
  }
  return parts;
}

function indexLabel(status: { state: string; indexed: number; total: number }): string {
  if (status.state === "indexing") {
    return "indexation " + (status.total > 0 ? Math.round((status.indexed / status.total) * 100) + " %" : "…");
  }
  if (status.state === "ready") return "index prêt · " + status.indexed.toLocaleString("fr-FR");
  if (status.state === "unavailable") return "index indisponible";
  return status.state;
}
