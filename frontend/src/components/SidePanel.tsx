import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type {
  CodeMapDataset,
  CodeMapNode,
  FileKind,
  MapSnapshot,
  ProjectSummary,
} from "../types";
import type { LayoutResult } from "../types/layout";
import { fileKindCss, FILE_KIND_LABELS } from "../canvas/renderer/theme";
import { formatBytes, formatNumber } from "../utils/format";
import { ALT_LABEL, MOD_LABEL, REVEAL_LABEL, SHIFT_LABEL } from "../utils/platform";
import { revealFile } from "../services/api";
import { CloseIcon, FileIcon, FolderIcon, SparklesIcon, TargetIcon } from "./icons";
import { CodeIntelPanel } from "./CodeIntelPanel";
import { GitPanel } from "../features/git/GitPanel";
import type { GitState } from "../features/git/useGit";
import { getNote, saveNote } from "../features/navigation/notes";
const MetadataView = lazy(() =>
  import("./MetadataView").then((module) => ({ default: module.MetadataView })),
);
import type { BackendStatus } from "../hooks/useBackendStatus";
import styles from "./SidePanel.module.css";

export interface SidePanelProps {
  readonly open: boolean;
  readonly dataset: CodeMapDataset | null;
  readonly layout: LayoutResult | null;
  readonly snapshot: MapSnapshot | null;
  readonly selected: CodeMapNode | null;
  readonly project: ProjectSummary | null;
  readonly mode: "demo" | "project";
  readonly onRevealLine: (fileId: string, line: number) => void;
  readonly onReadFile: (fileId: string) => void;
  readonly backend: BackendStatus;
  readonly onOpenProject: () => void;
  readonly onClose: () => void;
  readonly onFocusSelected: () => void;
  readonly onClearSelection: () => void;
  readonly favoriteIds: readonly string[];
  readonly onToggleFavorite: (id: string) => void;
  readonly git: GitState;
  readonly onOpenGitPath: (path: string) => void;
  readonly showGit: boolean;
  readonly showCodeIntel: boolean;
  readonly showNotes: boolean;
  readonly showFavorites: boolean;
  readonly showDiagnostics: boolean;
  readonly showMetadata: boolean;
  readonly showLegend: boolean;
  readonly showAI: boolean;
  readonly onExplainAI: (fileId: string) => void;
}

const KIND_ORDER: readonly FileKind[] = [
  "typescript",
  "javascript",
  "go",
  "python",
  "php",
  "csharp",
  "java",
  "rust",
  "c",
  "cpp",
  "json",
  "yaml",
  "markdown",
  "sql",
  "powershell",
  "css",
  "html",
  "terraform",
  "shell",
  "other",
];

export function SidePanel(props: SidePanelProps): ReactNode {
  if (!props.open) return null;

  const kindCounts = useMemo(() => {
    const counts = new Map<FileKind, number>();
    if (!props.dataset) return counts;
    for (const file of props.dataset.files) {
      counts.set(file.kind, (counts.get(file.kind) ?? 0) + 1);
    }
    return counts;
  }, [props.dataset]);

  const metadata = useMemo(() => {
    if (!props.selected) return "";
    return JSON.stringify(serializeNode(props.selected), null, 2);
  }, [props.selected]);

  return (
    <aside className={styles.panel} aria-label="Panneau de détails">
      <div className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Inspection</span>
          <h2 className={styles.title}>{props.selected ? "Sélection" : "Carte du projet"}</h2>
        </div>
        <button type="button" className={styles.close} onClick={props.onClose} title="Masquer le panneau">
          <CloseIcon size={15} />
        </button>
      </div>

      <div className={styles.scroll}>
        {props.selected ? (
          <SelectedDetails
            node={props.selected}
            metadata={metadata}
            dataset={props.dataset}
            project={props.project}
            onRevealLine={props.onRevealLine}
            onReadFile={props.onReadFile}
            onFocus={props.onFocusSelected}
            onClear={props.onClearSelection}
            favoriteIds={props.favoriteIds}
            onToggleFavorite={props.onToggleFavorite}
            projectId={props.project?.id ?? "demo"}
            showCodeIntel={props.showCodeIntel}
            showNotes={props.showNotes}
            showFavorites={props.showFavorites}
            showMetadata={props.showMetadata}
            showAI={props.showAI}
            onExplainAI={props.onExplainAI}
          />
        ) : (
          <Overview
            dataset={props.dataset}
            project={props.project}
            mode={props.mode}
            onOpenProject={props.onOpenProject}
          />
        )}

        {props.project && props.showGit ? (
          <GitPanel
            projectId={props.project.id}
            git={props.git}
            onOpenPath={props.onOpenGitPath}
          />
        ) : null}

        {props.showDiagnostics ? (
        <details className={styles.section}>
          <summary className={styles.sectionSummary}>Diagnostics</summary>
          <Metric label="Niveau de détail" value={props.snapshot?.lodLabel ?? "—"} />
          <Metric
            label="Fichiers visibles"
            value={
              props.snapshot
                ? formatNumber(props.snapshot.visibleFiles) +
                  " / " +
                  formatNumber(props.snapshot.totalFiles)
                : "—"
            }
          />
          <Metric
            label="Dossiers visibles"
            value={
              props.snapshot
                ? formatNumber(props.snapshot.visibleFolders) +
                  " / " +
                  formatNumber(props.snapshot.totalFolders)
                : "—"
            }
          />
          <Metric
            label="Image / s"
            value={props.snapshot ? props.snapshot.frameRate + " fps" : "—"}
          />
          <Metric
            label="Placement"
            value={props.snapshot ? props.snapshot.layoutMs.toFixed(1) + " ms" : "—"}
          />
          <Metric
            label="Construction GPU"
            value={props.snapshot ? props.snapshot.buildMs.toFixed(1) + " ms" : "—"}
          />
          <Metric label="Stratégie" value={props.layout?.strategy ?? "—"} />
          <Metric
            label="Layout"
            value={
              props.snapshot
                ? props.snapshot.layoutMode + " · " + props.snapshot.layoutSource
                : "—"
            }
          />
          <Metric
            label="Chunks visibles"
            value={
              props.snapshot
                ? props.snapshot.chunksVisible + " / " + props.snapshot.chunksTotal
                : "—"
            }
          />
        </details>
        ) : null}

        {props.showLegend ? (
        <section className={styles.section}>
          <SectionTitle>Légende</SectionTitle>
          <div className={styles.legend}>
            {KIND_ORDER.filter((kind) => (kindCounts.get(kind) ?? 0) > 0).map((kind) => (
              <div className={styles.legendRow} key={kind}>
                <span
                  className={styles.swatch}
                  style={{ backgroundColor: fileKindCss(kind) }}
                  aria-hidden="true"
                />
                <span className={styles.legendName}>{FILE_KIND_LABELS[kind]}</span>
                <span className={styles.legendCount}>
                  {formatNumber(kindCounts.get(kind) ?? 0)}
                </span>
              </div>
            ))}
          </div>
        </section>
        ) : null}

        <section className={styles.section}>
          <SectionTitle>Navigation</SectionTitle>
          <div className={styles.keys}>
            <KeyRow keys="Glisser" action="Déplacer la caméra" />
            <KeyRow keys="Molette" action="Zoomer sous le curseur" />
            <KeyRow keys="Double-clic" action="Ouvrir la lecture" />
            <KeyRow keys="F" action="Recentrer la carte" />
            <KeyRow keys={ALT_LABEL + "+← / →"} action="Vue précédente / suivante" />
            <KeyRow keys={MOD_LABEL + "+[ / ]"} action="Vue précédente / suivante" />
            <KeyRow keys={MOD_LABEL + "+F"} action="Rechercher dans le fichier" />
            <KeyRow keys={MOD_LABEL + "+G"} action="Résultat suivant" />
            <KeyRow keys={SHIFT_LABEL + "+" + MOD_LABEL + "+G"} action="Résultat précédent" />
            <KeyRow keys={MOD_LABEL + "+K"} action="Palette de commandes" />
            <KeyRow keys="H / M / L" action="Masquer ou afficher HUD / mini-carte / légende" />
            <KeyRow keys="?" action="Afficher les raccourcis" />
            <KeyRow keys="Échap" action="Fermer la lecture" />
            <KeyRow keys="+ / − · Page↑↓" action="Zoom avant / arrière" />
            <KeyRow keys="Flèches / WASD" action="Déplacer la caméra" />
            <KeyRow keys="Maj + direction" action="Déplacement rapide" />
            <KeyRow keys="Échap" action="Désélectionner" />
          </div>
        </section>
</div>
    </aside>
  );
}

function SelectedDetails(props: {
  node: CodeMapNode;
  metadata: string;
  dataset: CodeMapDataset | null;
  project: ProjectSummary | null;
  onRevealLine: (fileId: string, line: number) => void;
  onReadFile: (fileId: string) => void;
  onFocus: () => void;
  onClear: () => void;
  favoriteIds: readonly string[];
  onToggleFavorite: (id: string) => void;
  projectId: string;
  showCodeIntel: boolean;
  showNotes: boolean;
  showFavorites: boolean;
  showMetadata: boolean;
  showAI: boolean;
  onExplainAI: (fileId: string) => void;
}): ReactNode {
  const isFolder = props.node.type === "folder";
  const favorite = props.favoriteIds.includes(props.node.id);
  const [copied, setCopied] = useState(false);
  const [revealState, setRevealState] = useState<"idle" | "busy" | "error">("idle");
  const [note, setNote] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  useEffect(() => {
    setNote(getNote(props.projectId, props.node.id));
    setNoteSaved(false);
  }, [props.projectId, props.node.id]);
  const reveal = (): void => {
    setRevealState("busy");
    revealFile(props.node.id)
      .then(() => setRevealState("idle"))
      .catch(() => setRevealState("error"));
  };
  const copyPath = (): void => {
    void navigator.clipboard
      ?.writeText(props.node.path)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => setCopied(false));
  };
  return (
    <section className={styles.section}>
      <div className={styles.selectionHead}>
        <span className={styles.selectionIcon}>
          {isFolder ? <FolderIcon size={18} /> : <FileIcon size={18} />}
        </span>
        <div className={styles.selectionNameWrap}>
          <span className={styles.selectionKind}>{isFolder ? "Dossier" : "Fichier"}</span>
          <span className={styles.selectionName}>{props.node.name}</span>
        </div>
      </div>
      <div className={styles.pathRow}>
        <p className={styles.path}>{props.node.path || "."}</p>
        <button
          type="button"
          className={styles.copyPath}
          onClick={copyPath}
          title="Copier le chemin relatif"
        >
          {copied ? "Copié" : "Copier"}
        </button>
      </div>

      {props.node.type === "folder" ? (
        <div className={styles.detailGrid}>
          <Detail label="Sous-dossiers" value={formatNumber(props.node.stats.folders)} />
          <Detail label="Fichiers" value={formatNumber(props.node.stats.files)} />
          <Detail label="Taille" value={formatBytes(props.node.stats.totalBytes)} />
          <Detail label="Profondeur" value={String(props.node.depth)} />
        </div>
      ) : (
        <div className={styles.detailGrid}>
          <Detail label="Type" value={props.node.language} />
          <Detail label="Extension" value={props.node.extension} />
          <Detail label="Taille" value={formatBytes(props.node.size)} />
          <Detail label="Modifié" value={formatDate(props.node.modifiedAt)} />
        </div>
      )}

      {props.node.type === "file" && props.showAI ? (
        <button
          type="button"
          className={styles.aiButton}
          onClick={() => props.onExplainAI(props.node.id)}
          title="Expliquer ce fichier avec l'IA locale (expérimental)"
        >
          <SparklesIcon size={14} />
          <span>Expliquer avec l'IA</span>
          <span className={styles.aiTag}>Expérimental</span>
        </button>
      ) : null}

      {props.showNotes ? (
      <div className={styles.noteBox}>
        <label htmlFor="node-note">Note locale</label>
        <textarea
          id="node-note"
          value={note}
          placeholder="Idée, rappel, point à vérifier…"
          onChange={(event) => {
            setNote(event.target.value);
            setNoteSaved(false);
          }}
        />
        <div className={styles.noteActions}>
          <span>{noteSaved ? "Note enregistrée." : "Stockée localement, hors projet."}</span>
          <button
            type="button"
            onClick={() => {
              saveNote(props.projectId, props.node.id, note);
              setNoteSaved(true);
            }}
          >
            Enregistrer
          </button>
        </div>
      </div>
      ) : null}
      <div className={styles.actions}>
        {props.showFavorites ? (
          <button
            type="button"
            className={styles.actionButton}
            onClick={() => props.onToggleFavorite(props.node.id)}
            title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          >
            {favorite ? "★ Épinglé" : "☆ Épingler"}
          </button>
        ) : null}
        {props.node.type === "file" ? (
          <button
            type="button"
            className={styles.readButton}
            onClick={() => props.onReadFile(props.node.id)}
            title="Lire le fichier dans la carte"
          >
            Lire
          </button>
        ) : null}
        <button type="button" className={styles.actionButton} onClick={props.onFocus}>
          <TargetIcon size={13} />
          Cadrer
        </button>
        {props.node.type === "file" && props.project ? (
          <button
            type="button"
            className={styles.actionButton}
            onClick={reveal}
            disabled={revealState === "busy"}
            title={REVEAL_LABEL}
          >
            <FolderIcon size={13} />
            {revealState === "busy" ? "Ouverture…" : "Révéler"}
          </button>
        ) : null}
        <button type="button" className={styles.ghostButton} onClick={props.onClear}>
          Désélectionner
        </button>
      </div>
      {revealState === "error" ? (
        <p className={styles.revealError}>Impossible d'ouvrir le dossier dans le système.</p>
      ) : null}

      {props.node.type === "file" ? (
        <>
          {props.project && props.showCodeIntel ? (
            <CodeIntelPanel
              fileId={props.node.id}
              onRevealLine={props.onRevealLine}
              onNavigateFile={(fileId) => props.onRevealLine(fileId, 1)}
            />
          ) : null}
          {props.showMetadata ? (
            <details className={styles.metadataDetails}>
              <summary>Métadonnées JSON</summary>
              <Suspense fallback={<div className={styles.editorPlaceholder} />}>
                <MetadataView value={props.metadata} />
              </Suspense>
            </details>
          ) : null}
        </>
      ) : props.showMetadata ? (
        <>
          <div className={styles.metadataHead}>
            <SectionTitle>Métadonnées</SectionTitle>
          </div>
          <Suspense fallback={<div className={styles.editorPlaceholder} />}>
            <MetadataView value={props.metadata} />
          </Suspense>
        </>
      ) : null}
    </section>
  );
}

function Overview(props: {
  dataset: CodeMapDataset | null;
  project: ProjectSummary | null;
  mode: "demo" | "project";
  onOpenProject: () => void;
}): ReactNode {
  const project = props.project;
  return (
    <section className={styles.section}>
      <div className={styles.projectCard}>
        <span className={styles.eyebrow}>
          {props.mode === "project" ? "Projet local réel" : "Espace de démonstration"}
        </span>
        <h3>{props.dataset?.projectName ?? "—"}</h3>
        <p>
          {props.mode === "project"
            ? "Carte construite à partir des fichiers du disque, en lecture seule. Sélectionnez un fichier pour lire son contenu."
            : "Carte générée de façon déterministe. Ouvrez un dossier réel pour cartographier vos propres fichiers."}
        </p>
        {project ? <p className={styles.projectRoot}>{project.root}</p> : null}
        <div className={styles.bigStats}>
          <div>
            <strong>{formatNumber(props.dataset?.stats.files ?? 0)}</strong>
            <span>fichiers</span>
          </div>
          <div>
            <strong>{formatNumber(props.dataset?.stats.folders ?? 0)}</strong>
            <span>dossiers</span>
          </div>
          <div>
            <strong>{formatBytes(props.dataset?.stats.totalBytes ?? 0)}</strong>
            <span>volume</span>
          </div>
        </div>
        <div className={styles.seed}>
          {project
            ? "révision " + project.revision + " · scan " + project.scanMs.toFixed(0) + " ms · " +
              (project.exclusions?.length ?? 0) + " exclusion(s)"
            : "graine " + (props.dataset?.seed ?? "—") + " · profondeur max " +
              (props.dataset?.stats.maxDepth ?? "—")}
        </div>
        {project?.truncated ? (
          <div className={styles.projectWarning}>Scan tronqué : limite de sécurité atteinte.</div>
        ) : null}
        <button type="button" className={styles.projectButton} onClick={props.onOpenProject}>
          <FolderIcon size={13} />
          {props.mode === "project" ? "Gérer le projet" : "Ouvrir un dossier réel"}
        </button>
      </div>
    </section>
  );
}

function formatDate(value: string | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SectionTitle(props: { children: ReactNode }): ReactNode {
  return <h3 className={styles.sectionTitle}>{props.children}</h3>;
}

function Metric(props: { label: string; value: string }): ReactNode {
  return (
    <div className={styles.metric}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
}

function Detail(props: { label: string; value: string }): ReactNode {
  return (
    <div className={styles.detail}>
      <span>{props.label}</span>
      <strong title={props.value}>{props.value}</strong>
    </div>
  );
}

function KeyRow(props: { keys: string; action: string }): ReactNode {
  return (
    <div className={styles.keyRow}>
      <span className={styles.key}>{props.keys}</span>
      <span>{props.action}</span>
    </div>
  );
}

function serializeNode(node: CodeMapNode): Record<string, unknown> {
  if (node.type === "file") {
    return {
      id: node.id,
      type: "file",
      name: node.name,
      path: node.path,
      parentId: node.parentId,
      extension: node.extension,
      kind: node.kind,
      language: node.language,
      size: node.size,
    };
  }
  return {
    id: node.id,
    type: "folder",
    name: node.name,
    path: node.path,
    depth: node.depth,
    stats: node.stats,
    directFolders: node.childFolderIds.length,
    directFiles: node.childFileIds.length,
  };
}
