import { lazy, Suspense, type ReactNode } from "react";
import type { CodeMapDataset, FileNode, ProjectSummary } from "../types";
import { formatBytes, formatNumber } from "../utils/format";
import { useFileContent } from "../features/project/useFileContent";
import styles from "./ProjectFileContent.module.css";

const FileViewer = lazy(() =>
  import("./FileViewer").then((module) => ({ default: module.FileViewer })),
);

export interface ProjectFileContentProps {
  readonly file: FileNode;
  readonly dataset: CodeMapDataset | null;
  readonly project: ProjectSummary | null;
  readonly revealLine?: number;
}

export function ProjectFileContent(props: ProjectFileContentProps): ReactNode {
  const isProjectFile = Boolean(props.project && props.dataset?.source === "project");
  const fileContent = useFileContent(
    props.file,
    isProjectFile,
    props.project?.revision ?? null,
  );

  if (!isProjectFile) {
    return (
      <div className={styles.notice}>
        Mode démonstration : le contenu de ce fichier fictif n'est pas lisible sur le disque.
      </div>
    );
  }

  if (fileContent.loading) {
    return (
      <div className={styles.loading}>
        <span className={styles.spinner} aria-hidden="true" />
        Lecture du fichier…
      </div>
    );
  }

  if (fileContent.error) {
    return <div className={styles.error}>{fileContent.error}</div>;
  }

  const response = fileContent.response;
  if (!response) return null;
  const displayedLines =
    fileContent.content === "" ? 0 : fileContent.content.split("\n").length;

  return (
    <div className={styles.content}>
      <div className={styles.metaRow}>
        <span>{response.binary ? "binaire" : response.encoding.toUpperCase()}</span>
        {!response.binary ? (
          <span>
            {formatNumber(displayedLines)} ligne{displayedLines > 1 ? "s" : ""}
          </span>
        ) : null}
        <span>{formatBytes(response.size)}</span>
        {!response.binary ? (
          <span>{formatNumber(fileContent.loadedBytes)} caractères</span>
        ) : null}
      </div>

      {response.binary ? (
        <div className={styles.binary}>
          <strong>Fichier binaire</strong>
          <span>{response.message ?? "Ce fichier ne peut pas être affiché comme du texte."}</span>
        </div>
      ) : (
        <>
          <Suspense fallback={<div className={styles.editorPlaceholder}>Chargement de l'éditeur…</div>}>
            <FileViewer
              file={props.file}
              value={fileContent.content}
              revealLine={props.revealLine}
            />
          </Suspense>
          {response.truncated ? (
            <div className={styles.truncated}>
              <span>
                {response.message ??
                  "Aperçu limité pour préserver les performances."}
              </span>
              {fileContent.canLoadMore ? (
                <button type="button" onClick={fileContent.loadMore} disabled={fileContent.loadingMore}>
                  {fileContent.loadingMore
                    ? "Chargement…"
                    : "Charger la suite (" + formatBytes(512 * 1024) + ")"}
                </button>
              ) : (
                <span className={styles.limit}>Limite de prévisualisation atteinte.</span>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
