import { useEffect, useState, type ReactNode } from "react";
import type { GitDiffResponse, GitStatusFile } from "../../types";
import type { GitState } from "./useGit";
import { fetchGitDiff } from "../../services/api";
import { GIT_STATUS_COLORS, GIT_STATUS_LABELS, colorCss } from "../../canvas/renderer/theme";
import styles from "./GitPanel.module.css";

export interface GitPanelProps {
  readonly projectId: string;
  readonly git: GitState;
  readonly onOpenPath: (path: string) => void;
}

function statusLabel(file: GitStatusFile): string {
  switch (file.status) {
    case "conflicted":
      return "Conflit";
    case "copied":
      return "Copié";
    case "typechanged":
      return "Type changé";
    default:
      return GIT_STATUS_LABELS[file.status as keyof typeof GIT_STATUS_LABELS] ?? file.status;
  }
}

export function GitPanel(props: GitPanelProps): ReactNode {
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [diff, setDiff] = useState<GitDiffResponse | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const repository = props.git.status?.repository;
  const files = props.git.status?.files ?? [];

  useEffect(() => {
    setDiffPath(null);
    setDiff(null);
    setDiffError(null);
  }, [props.projectId]);

  useEffect(() => {
    if (!diffPath) return;
    let disposed = false;
    setDiffLoading(true);
    fetchGitDiff(diffPath)
      .then((response) => {
        if (disposed) return;
        setDiff(response);
        setDiffError(null);
      })
      .catch((error: unknown) => {
        if (disposed) return;
        setDiff(null);
        setDiffError(error instanceof Error ? error.message : "Diff indisponible.");
      })
      .finally(() => {
        if (!disposed) setDiffLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [diffPath, props.git.status?.repository.updatedAt]);

  if (props.git.loading && !props.git.status) {
    return (
      <section className={styles.section}>
        <div className={styles.head}><span>Git</span></div>
        <p className={styles.state}>Lecture du dépôt…</p>
      </section>
    );
  }

  if (props.git.error) {
    return (
      <section className={styles.section}>
        <div className={styles.head}>
          <span>Git</span>
          <button type="button" onClick={props.git.refresh}>Réessayer</button>
        </div>
        <p className={styles.error}>{props.git.error}</p>
      </section>
    );
  }

  if (!repository || !repository.available) {
    return (
      <section className={styles.section}>
        <div className={styles.head}>
          <span>Git</span>
          <button type="button" onClick={props.git.refresh}>Actualiser</button>
        </div>
        <p className={styles.state}>Aucun dépôt Git détecté pour ce projet.</p>
      </section>
    );
  }

  return (
    <section className={styles.section}>
      <div className={styles.head}>
        <span>Git</span>
        <button type="button" onClick={props.git.refresh} disabled={props.git.loading}>
          Actualiser
        </button>
      </div>
      <div className={styles.repo}>
        <strong>{repository.branch || (repository.detached ? "HEAD détaché" : "—")}</strong>
        <span className={styles.hash}>{repository.head || ""}</span>
        {repository.ahead ? <span className={styles.ahead}>↑{repository.ahead}</span> : null}
        {repository.behind ? <span className={styles.behind}>↓{repository.behind}</span> : null}
        <span className={repository.dirty ? styles.dirty : styles.clean}>
          {repository.dirty ? "modifié" : "propre"}
        </span>
      </div>

      <div className={styles.subhead}>
        <span>{files.length} changement{files.length > 1 ? "s" : ""}</span>
        {props.git.status?.truncated ? <span>liste tronquée</span> : null}
      </div>
      {files.length === 0 ? (
        <p className={styles.state}>Aucun fichier modifié.</p>
      ) : (
        <div className={styles.files}>
          {files.map((file) => {
            const color = GIT_STATUS_COLORS[
              file.status === "conflicted"
                ? "conflict"
                : file.status === "copied" || file.status === "typechanged"
                  ? "renamed"
                  : file.status as keyof typeof GIT_STATUS_COLORS
            ];
            return (
              <button
                key={file.path}
                type="button"
                className={styles.file + (diffPath === file.path ? " " + styles.selected : "")}
                onClick={() => {
                  setDiffPath(file.path);
                  props.onOpenPath(file.path);
                }}
                title={file.oldPath ? file.oldPath + " → " + file.path : file.path}
              >
                <span className={styles.dot} style={{ backgroundColor: colorCss(color ?? 0x6f7b8d) }} />
                <span className={styles.path}>{file.path}</span>
                <span className={styles.status}>{statusLabel(file)}</span>
              </button>
            );
          })}
        </div>
      )}

      {diffPath ? (
        <div className={styles.diff}>
          <div className={styles.diffHead}>
            <span>{diffPath}</span>
            <button type="button" onClick={() => setDiffPath(null)}>Fermer</button>
          </div>
          {diffLoading ? <p className={styles.state}>Chargement du diff…</p> : null}
          {diffError ? <p className={styles.error}>{diffError}</p> : null}
          {diff ? (
            diff.staged.text || diff.unstaged.text ? (
              <>
                {diff.staged.text ? (
                  <div>
                    <span className={styles.diffLabel}>Index</span>
                    <pre className={styles.diffText}>{diff.staged.text}</pre>
                  </div>
                ) : null}
                {diff.unstaged.text ? (
                  <div>
                    <span className={styles.diffLabel}>Travail</span>
                    <pre className={styles.diffText}>{diff.unstaged.text}</pre>
                  </div>
                ) : null}
              </>
            ) : (
              <p className={styles.state}>Aucun changement textuel affichable (binaire, renommage ou fichier vide).</p>
            )
          ) : null}
        </div>
      ) : null}

      {props.git.commits.length > 0 ? (
        <details className={styles.commits}>
          <summary>Commits récents ({props.git.commits.length})</summary>
          {props.git.commits.slice(0, 8).map((commit) => (
            <div key={commit.hash} className={styles.commit}>
              <span className={styles.hash}>{commit.shortHash}</span>
              <span className={styles.subject}>{commit.subject}</span>
              <span className={styles.author}>{commit.author}</span>
            </div>
          ))}
        </details>
      ) : null}
    </section>
  );
}
