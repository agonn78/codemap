import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDialogFocus } from "../hooks/useDialogFocus";
import type { ProjectLoadProgress, ProjectRef, ProjectSummary } from "../types";
import { formatBytes, formatNumber } from "../utils/format";
import { CloseIcon, FolderIcon, TargetIcon } from "./icons";
import styles from "./ProjectDialog.module.css";

export interface ProjectDialogProps {
  readonly open: boolean;
  readonly mode: "demo" | "project";
  readonly activeProject: ProjectSummary | null;
  readonly projects: readonly ProjectRef[];
  readonly loading: ProjectLoadProgress | null;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onPick: () => void;
  readonly onOpenRecent: (projectId: string) => void;
  readonly onRefresh: () => void;
  readonly onSaveExclusions: (patterns: readonly string[]) => void;
}

export function ProjectDialog(props: ProjectDialogProps): ReactNode {
  const [exclusions, setExclusions] = useState("");
  const dialogRef = useRef<HTMLElement | null>(null);
  useDialogFocus(props.open, dialogRef, props.onClose);

  useEffect(() => {
    setExclusions((props.activeProject?.exclusions ?? []).join("\n"));
  }, [props.activeProject?.id, props.activeProject?.exclusions]);

  const parsed = useMemo(
    () => exclusions.split(/\r?\n|,/).map((value) => value.trim()).filter(Boolean),
    [exclusions],
  );

  if (!props.open) return null;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-dialog-title"
      >
        <header className={styles.header}>
          <div>
            <span className={styles.eyebrow}>Espace de travail</span>
            <h2 id="project-dialog-title">Projet local</h2>
          </div>
          <button type="button" className={styles.close} onClick={props.onClose} title="Fermer">
            <CloseIcon size={15} />
          </button>
        </header>

        <div className={styles.body}>
          <div className={styles.openRow}>
            <button
              type="button"
              className={styles.primary}
              onClick={props.onPick}
              disabled={Boolean(props.loading)}
              data-autofocus
            >
              <FolderIcon size={15} />
              {props.loading ? "Traitement…" : "Choisir un dossier…"}
            </button>
            <p>
              Le dossier est choisi via le sélecteur natif du système. Aucun chemin absolu n'est
              envoyé librement à l'API.
            </p>
          </div>

          {props.loading ? (
            <div className={styles.progress}>
              <div className={styles.progressHead}>
                <span>{props.loading.message}</span>
                <span>
                  {props.loading.total > 1
                    ? Math.round((props.loading.loaded / props.loading.total) * 100) + " %"
                    : "…"}
                </span>
              </div>
              <div className={styles.progressTrack}>
                <span
                  style={{
                    width:
                      props.loading.total > 1
                        ? Math.min(100, Math.round((props.loading.loaded / props.loading.total) * 100)) + "%"
                        : "18%",
                  }}
                />
              </div>
            </div>
          ) : null}

          {props.error ? <div className={styles.error}>{props.error}</div> : null}

          {props.activeProject ? (
            <div className={styles.active}>
              <div className={styles.activeHead}>
                <div>
                  <span className={styles.activeLabel}>Projet actif</span>
                  <h3>{props.activeProject.name}</h3>
                </div>
                <span className={styles.revision}>r{props.activeProject.revision}</span>
              </div>
              <p className={styles.root} title={props.activeProject.root}>
                {props.activeProject.root}
              </p>
              <div className={styles.stats}>
                <span>{formatNumber(props.activeProject.files)} fichiers</span>
                <span>{formatNumber(props.activeProject.folders)} dossiers</span>
                <span>{formatBytes(props.activeProject.totalBytes)}</span>
                <span>{props.activeProject.scanMs.toFixed(0)} ms</span>
              </div>
              {props.activeProject.truncated ? (
                <div className={styles.warning}>Scan tronqué : la limite de sécurité a été atteinte.</div>
              ) : null}
              {props.activeProject.warnings && props.activeProject.warnings.length > 0 ? (
                <details className={styles.warnings}>
                  <summary>{props.activeProject.warnings.length} avertissement(s) de scan</summary>
                  <ul>
                    {props.activeProject.warnings.slice(0, 12).map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </details>
              ) : null}

              <div className={styles.exclusions}>
                <label htmlFor="project-exclusions">Exclusions personnalisées</label>
                <textarea
                  id="project-exclusions"
                  value={exclusions}
                  spellCheck={false}
                  placeholder={"*.log\nmon-dossier-genere"}
                  onChange={(event) => setExclusions(event.target.value)}
                />
                <div className={styles.exclusionActions}>
                  <span>
                    Un motif par ligne. Les exclusions par défaut restent actives (node_modules,
                    .git, dist…).
                  </span>
                  <button
                    type="button"
                    onClick={() => props.onSaveExclusions(parsed)}
                    disabled={Boolean(props.loading)}
                  >
                    Appliquer
                  </button>
                </div>
              </div>

              <div className={styles.actions}>
                <button type="button" onClick={props.onRefresh} disabled={Boolean(props.loading)}>
                  <TargetIcon size={13} />
                  Réconcilier le dossier
                </button>
                <button type="button" className={styles.ghost} onClick={props.onClose}>
                  Retour à la carte
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.empty}>
              <strong>Mode démonstration</strong>
              <p>
                Ouvrez un dossier réel pour remplacer progressivement les données fictives. Le
                moteur de carte, la caméra et le LOD restent identiques.
              </p>
            </div>
          )}

          <div className={styles.recent}>
            <div className={styles.recentHead}>
              <span>Projets récents</span>
              <span>{props.projects.length}</span>
            </div>
            {props.projects.length === 0 ? (
              <p className={styles.recentEmpty}>Aucun projet enregistré pour le moment.</p>
            ) : (
              <div className={styles.recentList}>
                {props.projects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    className={styles.recentItem + (props.activeProject?.id === project.id ? " " + styles.recentActive : "")}
                    onClick={() => props.onOpenRecent(project.id)}
                    disabled={Boolean(props.loading)}
                  >
                    <FolderIcon size={13} />
                    <span className={styles.recentName}>{project.name}</span>
                    <span className={styles.recentPath}>{project.root}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}