import { describe, expect, it } from "vitest";
import type { RelationEdge, RelationsGraph } from "../../types";
import {
  DEFAULT_RELATION_FILTERS,
  neighborhoodDirections,
  relationDirection,
  relationEdgeVisible,
  sanitizeRelationFilters,
  visibleRelationEdges,
} from "./model";

function edge(partial: Partial<RelationEdge>): RelationEdge {
  return {
    from: "a",
    to: "b",
    kind: "include",
    certainty: "certain",
    count: 1,
    resolved: true,
    external: false,
    confidence: 0.9,
    resolutionConfidence: 0.9,
    ...partial,
  };
}

describe("relations filters", () => {
  it("filters by kind and certainty", () => {
    const filters = sanitizeRelationFilters({
      kinds: { include: false },
      minCertainty: "probable",
    });
    expect(relationEdgeVisible(edge({ kind: "import" }), filters)).toBe(true);
    expect(relationEdgeVisible(edge({ kind: "include" }), filters)).toBe(false);
    expect(
      relationEdgeVisible(edge({ kind: "implementation", certainty: "approximate" }), filters),
    ).toBe(false);
    expect(
      visibleRelationEdges(
        [edge({}), edge({ to: "c", kind: "import" })],
        DEFAULT_RELATION_FILTERS,
      ),
    ).toHaveLength(2);
  });

  it("falls back to safe defaults for malformed values", () => {
    const filters = sanitizeRelationFilters({ kinds: { import: "yes" }, minCertainty: "?" });
    expect(filters.minCertainty).toBe("approximate");
    expect(filters.kinds.import).toBe(true);
    expect(filters.kinds.include).toBe(true);
  });
});

describe("relations highlight", () => {
  it("classifies outgoing, incoming and indirect edges", () => {
    expect(relationDirection(edge({ from: "focus", to: "x" }), "focus")).toBe("out");
    expect(relationDirection(edge({ from: "x", to: "focus" }), "focus")).toBe("in");
    expect(relationDirection(edge({ from: "x", to: "y" }), "focus")).toBe("indirect");
    expect(relationDirection(edge({}), null)).toBeNull();
  });

  it("builds directions keyed by edge for the selected focus", () => {
    const graph: RelationsGraph = {
      scope: "neighborhood",
      granularity: "file",
      focus: "focus",
      nodes: [],
      edges: [
        edge({ from: "focus", to: "b" }),
        edge({ from: "b", to: "focus", kind: "import" }),
        edge({ from: "b", to: "c" }),
      ],
      totalEdges: 3,
      hiddenEdges: 0,
      files: 3,
      folders: 0,
      external: 0,
      unresolved: 0,
      kinds: {},
      truncated: false,
      generatedAt: "",
    };
    const directions = neighborhoodDirections(graph);
    expect(directions.get("focus|b|include")).toBe("out");
    expect(directions.get("b|focus|import")).toBe("in");
    expect(directions.get("b|c|include")).toBe("indirect");
  });
});
