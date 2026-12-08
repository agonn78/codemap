import { useMemo, useState, type ReactNode } from "react";
import type { RelationEdge, RelationGranularity, RelationsGraph } from "../types";
import type { RelationsController } from "../features/relations/useRelations";
import {
  CERTAINTY_LABELS,
  CERTAINTY_ORDER,
  RELATION_KINDS,
  RELATION_LABELS,
  formatRelationCount,
  relationEdgeTitle,
  type RelationFilters,
} from "../features/relations/model";
import { CloseIcon } from "./icons";
import styles from "./RelationsPanel.module.css";

export interface RelationsPanelProps {
  readonly open: boolean;
  readonly controller: RelationsController;
  readonly granularity: "auto" | RelationGranularity;
  readonly effectiveGranularity: RelationGranularity;
  readonly filters: RelationFilters;
  readonly focusId: string | null;
  readonly focusName?: string;
  readonly canUseRelations: boolean;
  readonly onGranularityChange: (value: "auto" | RelationGranularity) => void;
  readonly onFiltersChange: (value: RelationFilters) => void;
  readonly onNavigate: (id: string, line?: number) => void;
  readonly onClose: () => void;
}

const SECTION_LIMIT = 40;

function nodeName(graph: RelationsGraph | null, id: string): string {
  const node = graph?.nodes.find((candidate) => candidate.id === id);
  return node?.path ?? node?.name ?? id;
}

function edgeTarget(edge: RelationEdge): string {
  return edge.to;
}

export function RelationsPanel(props: RelationsPanelProps): ReactNode {
  const [showFilters, setShowFilters] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const graph = props.focusId ? props.controller.neighborhood : props.controller.overview;
  const focus = props.focusId;

  const focusFolderId = useMemo(() => {
    if (!focus) return null;
    const node =
      props.controller.neighborhood?.nodes.find((candidate) => candidate.id === focus) ??
      props.controller.overview?.nodes.find((candidate) => candidate.id === focus);
    return node?.folderId ?? null;
  }, [focus, props.controller.neighborhood, props.controller.overview]);

  const moduleEdges = useMemo(() => {
    const overview = props.controller.overview;
    if (!focusFolderId || overview?.granularity !== "folder") return [];
    return overview.edges.filter(
      (edge) => edge.from === focusFolderId || edge.to === focusFolderId,
    );
  }, [focusFolderId, props.controller.overview]);

  const groups = useMemo(() => {
    const neighborhood = props.controller.neighborhood;
    const overview = props.controller.overview;
    if (!neighborhood) {
      return { outgoing: [], incoming: [], indirect: [], overview: overview?.edges ?? [] };
    }
    const outgoing: RelationEdge[] = [];
    const incoming: RelationEdge[] = [];
    const indirect: RelationEdge[] = [];
    for (const edge of neighborhood.edges) {
      if (edge.from === focus) outgoing.push(edge);
      else if (edge.to === focus) incoming.push(edge);
      else indirect.push(edge);
    }
    return { outgoing, incoming, indirect, overview: overview?.edges ?? [] };
  }, [focus, props.controller.neighborhood, props.controller.overview]);

  if (!props.open) return null;

  const total = graph?.totalEdges ?? 0;
  const hidden = graph?.hiddenEdges ?? 0;
  const external = graph?.external ?? 0;
  const unresolved = graph?.unresolved ?? 0;
  const limit = expanded ? 200 : SECTION_LIMIT;
  const displayedKinds = RELATION_KINDS.filter((kind) => (graph?.kinds[kind] ?? 0) > 0);

  return (
    <aside className={styles.panel} aria-label="Relations entre fichiers">
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Architecture du projet</span>
          <h2 className={styles.title}>
            Relations
            <span className={styles.experimental} title="Fonctionnalité expérimentale, sujette à des bugs">
              Expérimental
            </span>
          </h2>
        </div>
        <button
          type="button"
          className={styles.close}
          onClick={props.onClose}
          title="Désactiver le mode Relations"
          aria-label="Désactiver le mode Relations"
        >
          <CloseIcon size={15} />
        </button>
      </header>

      {!props.canUseRelations ? (
        <div className={styles.empty}>
          <p>
            Les relations sont calculées à partir de l'index du projet. Ouvrez un dossier réel
            et laissez l'analyse se terminer pour voir les inclusions, imports et dépendances.
          </p>
          <p className={styles.note}>
            La démonstration synthétique ne contient pas de code source réel.
          </p>
        </div>
      ) : (
        <>
          <div className={styles.summary} aria-live="polite">
            <span>
              <strong>{formatRelationCount(total)}</strong>
              <span> relations</span>
            </span>
            <span>
              <strong>{formatRelationCount(graph?.files ?? 0)}</strong>
              <span> fichiers</span>
            </span>
            <span>
              <strong>{formatRelationCount(graph?.folders ?? 0)}</strong>
              <span> dossiers</span>
            </span>
            {hidden > 0 ? <span className={styles.hidden}>{formatRelationCount(hidden)} masquées</span> : null}
          </div>

          <div className={styles.toolbar}>
            <div className={styles.segmented} role="group" aria-label="Granularité des relations">
              {(["auto", "file", "folder"] as const).map((value) => {
                const label = value === "auto" ? "Auto" : value === "file" ? "Fichiers" : "Dossiers";
                return (
                  <button
                    key={value}
                    type="button"
                    className={styles.segment + (props.granularity === value ? " " + styles.segmentActive : "")}
                    aria-pressed={props.granularity === value}
                    onClick={() => props.onGranularityChange(value)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className={styles.filterToggle}
              aria-expanded={showFilters}
              onClick={() => setShowFilters((value) => !value)}
            >
              Filtres
            </button>
          </div>

          {showFilters ? (
            <div className={styles.filters}>
              <label className={styles.certainty}>
                <span>Certitude minimale</span>
                <select
                  value={props.filters.minCertainty}
                  onChange={(event) =>
                    props.onFiltersChange({
                      ...props.filters,
                      minCertainty: event.target.value as RelationFilters["minCertainty"],
                    })
                  }
                >
                  {CERTAINTY_ORDER.map((certainty) => (
                    <option key={certainty} value={certainty}>
                      {CERTAINTY_LABELS[certainty]}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className={styles.kinds}>
                <legend>Natures</legend>
                {RELATION_KINDS.map((kind) => (
                  <label key={kind} className={styles.kindRow}>
                    <input
                      type="checkbox"
                      checked={props.filters.kinds[kind]}
                      onChange={(event) =>
                        props.onFiltersChange({
                          ...props.filters,
                          kinds: { ...props.filters.kinds, [kind]: event.target.checked },
                        })
                      }
                    />
                    <span className={styles.kindDot} data-kind={kind} aria-hidden="true" />
                    {RELATION_LABELS[kind]}
                  </label>
                ))}
              </fieldset>
              <div className={styles.metaLine}>
                <span>{displayedKinds.length} nature(s) affichée(s)</span>
                {external > 0 ? <span>{formatRelationCount(external)} paquets externes hors carte</span> : null}
                {unresolved > 0 ? <span>{formatRelationCount(unresolved)} non résolues</span> : null}
              </div>
            </div>
          ) : null}

          {props.controller.loading && !graph ? (
            <div className={styles.loading}>Analyse des relations…</div>
          ) : props.controller.error ? (
            <div className={styles.error}>{props.controller.error}</div>
          ) : total === 0 ? (
            <div className={styles.empty}>
              <p>Aucune relation détectée pour le moment.</p>
              <p className={styles.note}>
                L'analyse lit les imports, includes, using et les paires source/en-tête.
                L'indexation peut être encore en cours.
              </p>
            </div>
          ) : focus ? (
            <>
              <div className={styles.focus}>
                <span className={styles.focusLabel}>Fichier sélectionné</span>
                <strong>{props.focusName ?? focus}</strong>
                <button type="button" onClick={() => props.onNavigate(focus)}>
                  Cadrer
                </button>
              </div>
              <EdgeSection
                title="Dépend de"
                hint="sortantes"
                edges={groups.outgoing.slice(0, limit)}
                graph={props.controller.neighborhood ?? props.controller.overview}
                onNavigate={props.onNavigate}
                empty="Aucune dépendance sortante détectée."
              />
              <EdgeSection
                title="Utilisé par"
                hint="entrantes"
                edges={groups.incoming.slice(0, limit)}
                graph={props.controller.neighborhood ?? props.controller.overview}
                onNavigate={props.onNavigate}
                empty="Aucun fichier ne dépend de celui-ci."
              />
              {groups.indirect.length > 0 ? (
                <EdgeSection
                  title="Indirect"
                  hint="profondeur 2"
                  edges={groups.indirect.slice(0, limit)}
                  graph={props.controller.neighborhood ?? props.controller.overview}
                  onNavigate={props.onNavigate}
                  empty=""
                />
              ) : null}
              {moduleEdges.length > 0 ? (
                <EdgeSection
                  title="Modules liés"
                  hint="dossiers"
                  edges={moduleEdges.slice(0, limit)}
                  graph={props.controller.overview}
                  onNavigate={props.onNavigate}
                  empty=""
                />
              ) : null}
            </>
          ) : (
            <EdgeSection
              title="Relations principales"
              hint={props.effectiveGranularity === "folder" ? "modules" : "fichiers"}
              edges={(groups.overview ?? []).slice(0, limit)}
              graph={props.controller.overview}
              onNavigate={props.onNavigate}
              empty="Aucune relation."
            />
          )}

          {graph && (graph.totalEdges > limit) ? (
            <button type="button" className={styles.more} onClick={() => setExpanded(true)}>
              Afficher plus de relations
            </button>
          ) : null}

          <footer className={styles.footer}>
            <span>
              Analyse syntaxique locale. Traits pleins : certaine. Tirets : probable.
              Pointillés : approximative.
            </span>
            <span>
              Sélectionnez un fichier sur la carte pour isoler ses dépendances directes et
              indirectes.
            </span>
          </footer>
        </>
      )}
    </aside>
  );
}

function EdgeSection(props: {
  readonly title: string;
  readonly hint: string;
  readonly edges: readonly RelationEdge[];
  readonly graph: RelationsGraph | null;
  readonly onNavigate: (id: string, line?: number) => void;
  readonly empty: string;
}): ReactNode {
  return (
    <section className={styles.section} aria-label={props.title}>
      <div className={styles.sectionHead}>
        <h3>{props.title}</h3>
        <span>{props.hint}</span>
      </div>
      {props.edges.length === 0 ? (
        props.empty ? <p className={styles.emptyLine}>{props.empty}</p> : null
      ) : (
        <ul className={styles.edgeList}>
          {props.edges.map((edge, index) => (
            <li key={edge.from + "|" + edge.to + "|" + edge.kind + "|" + index}>
              <button
                type="button"
                className={styles.edge}
                onClick={() => props.onNavigate(edgeTarget(edge), edge.line)}
                title={
                  relationEdgeTitle(edge) +
                  " — ouvrir " +
                  nodeName(props.graph, edgeTarget(edge))
                }
              >
                <span className={styles.edgeKind} data-kind={edge.kind}>
                  {RELATION_LABELS[edge.kind] ?? edge.kind}
                </span>
                <span className={styles.edgeBody}>
                  <span className={styles.edgePath}>{edge.fromPath ?? nodeName(props.graph, edge.from)}</span>
                  <span className={styles.edgeArrow}>→</span>
                  <span className={styles.edgePath}>{edge.toPath ?? nodeName(props.graph, edge.to)}</span>
                </span>
                <span className={styles.edgeMeta}>
                  {CERTAINTY_LABELS[edge.certainty]}
                  {edge.count > 1 ? " · ×" + edge.count : ""}
                  {edge.line ? " · L" + edge.line : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
