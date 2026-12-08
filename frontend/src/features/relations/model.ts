import type {
  RelationCertainty,
  RelationEdge,
  RelationKind,
  RelationsGraph,
} from "../../types";

export const RELATION_KINDS: readonly RelationKind[] = [
  "include",
  "import",
  "using",
  "namespace",
  "module",
  "implementation",
  "dependency",
];

export const RELATION_LABELS: Readonly<Record<RelationKind, string>> = {
  include: "Inclusion",
  import: "Import",
  using: "Using / use",
  namespace: "Namespace",
  module: "Module",
  implementation: "Implémentation",
  dependency: "Dépendance",
};

export const RELATION_COLORS: Readonly<Record<RelationKind, string>> = {
  include: "#d9a441",
  import: "#5aa9f0",
  using: "#a78bfa",
  namespace: "#c084fc",
  module: "#7f9bb8",
  implementation: "#59b98a",
  dependency: "#8aa4bf",
};

export const CERTAINTY_LABELS: Readonly<Record<RelationCertainty, string>> = {
  certain: "Certaine",
  probable: "Probable",
  approximate: "Approximative",
};

export const CERTAINTY_ORDER: readonly RelationCertainty[] = [
  "certain",
  "probable",
  "approximate",
];

export type RelationDirection = "out" | "in" | "indirect";

export interface RelationFilters {
  readonly kinds: Readonly<Record<RelationKind, boolean>>;
  readonly minCertainty: RelationCertainty;
}

export const DEFAULT_RELATION_FILTERS: RelationFilters = {
  kinds: {
    include: true,
    import: true,
    using: true,
    namespace: true,
    module: true,
    implementation: true,
    dependency: true,
  },
  minCertainty: "approximate",
};

function isCertainty(value: unknown): value is RelationCertainty {
  return value === "certain" || value === "probable" || value === "approximate";
}

export function sanitizeRelationFilters(value: unknown): RelationFilters {
  if (!value || typeof value !== "object") return DEFAULT_RELATION_FILTERS;
  const candidate = value as Record<string, unknown>;
  const kinds = { ...DEFAULT_RELATION_FILTERS.kinds };
  if (candidate.kinds && typeof candidate.kinds === "object") {
    const stored = candidate.kinds as Record<string, unknown>;
    for (const kind of RELATION_KINDS) {
      if (typeof stored[kind] === "boolean") kinds[kind] = stored[kind];
    }
  }
  return {
    kinds,
    minCertainty: isCertainty(candidate.minCertainty)
      ? candidate.minCertainty
      : DEFAULT_RELATION_FILTERS.minCertainty,
  };
}

export function certaintyRank(value: RelationCertainty): number {
  switch (value) {
    case "certain":
      return 3;
    case "probable":
      return 2;
    default:
      return 1;
  }
}

export function relationKindEnabled(
  filters: RelationFilters,
  kind: RelationKind,
): boolean {
  return filters.kinds[kind] !== false;
}

export function relationEdgeVisible(
  edge: RelationEdge,
  filters: RelationFilters,
): boolean {
  return (
    relationKindEnabled(filters, edge.kind) &&
    certaintyRank(edge.certainty) >= certaintyRank(filters.minCertainty)
  );
}

export function visibleRelationEdges(
  edges: readonly RelationEdge[],
  filters: RelationFilters,
): RelationEdge[] {
  return edges.filter((edge) => relationEdgeVisible(edge, filters));
}

export function relationEdgeKey(edge: RelationEdge): string {
  return edge.from + "|" + edge.to + "|" + edge.kind;
}

/** Classifies one edge relative to the selected file. */
export function relationDirection(
  edge: RelationEdge,
  focusId: string | null,
): RelationDirection | null {
  if (!focusId) return null;
  if (edge.from === focusId) return "out";
  if (edge.to === focusId) return "in";
  return "indirect";
}

/**
 * Keeps the strongest direction per visual pair so an A→B and B→A pair can
 * still be drawn as two distinct arrows. Direct out wins over indirect.
 */
export function neighborhoodDirections(
  graph: RelationsGraph | null,
): ReadonlyMap<string, RelationDirection> {
  const result = new Map<string, RelationDirection>();
  if (!graph?.focus) return result;
  for (const edge of graph.edges) {
    const direction = relationDirection(edge, graph.focus);
    if (!direction) continue;
    const key = relationEdgeKey(edge);
    const current = result.get(key);
    if (!current || direction === "out" || (direction === "in" && current === "indirect")) {
      result.set(key, direction);
    }
  }
  return result;
}

/** Prefers the relation type with the largest aggregate count. */
export function dominantRelationKind(edge: RelationEdge): RelationKind {
  if (!edge.kinds) return edge.kind;
  let best = edge.kind;
  let bestCount = -1;
  for (const kind of RELATION_KINDS) {
    const count = edge.kinds[kind] ?? 0;
    if (count > bestCount) {
      best = kind;
      bestCount = count;
    }
  }
  return best;
}

export function relationEdgeTitle(edge: RelationEdge): string {
  const pieces = [
    RELATION_LABELS[edge.kind] ?? edge.kind,
    CERTAINTY_LABELS[edge.certainty],
    edge.count > 1 ? edge.count + " relations" : "1 relation",
  ];
  if (edge.reason) pieces.push(edge.reason);
  return pieces.join(" · ");
}

export function formatRelationCount(value: number): string {
  return value.toLocaleString("fr-FR");
}
