import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SearchResult, SearchState } from "../features/search/useSearch";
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
          type="search"
          value={search.query}
          placeholder="Rechercher un fichier ou dossier…"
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
        <div className={styles.results} role="listbox" aria-label="Résultats de recherche">
          {search.loading ? <div className={styles.state}>Recherche…</div> : null}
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
              </span>
              {result.extension ? <span className={styles.resultExt}>{result.extension}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
