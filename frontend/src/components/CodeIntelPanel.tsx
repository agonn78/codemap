import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Dependency, DependencyGraph, FileSymbol } from "../types";
import {
  fetchDependencyGraph,
  fetchFileDependencies,
  fetchFileSymbols,
} from "../services/api";
import styles from "./CodeIntelPanel.module.css";

export interface CodeIntelPanelProps {
  readonly fileId: string;
  readonly onRevealLine: (fileId: string, line: number) => void;
}

interface IntelState {
  readonly symbols: readonly FileSymbol[];
  readonly dependencies: readonly Dependency[];
  readonly graph: DependencyGraph | null;
  readonly loading: boolean;
  readonly error: string | null;
}

const EMPTY: IntelState = {
  symbols: [],
  dependencies: [],
  graph: null,
  loading: true,
  error: null,
};

export function CodeIntelPanel(props: CodeIntelPanelProps): ReactNode {
  const [state, setState] = useState<IntelState>(EMPTY);
  const [openSymbols, setOpenSymbols] = useState(true);
  const [openDeps, setOpenDeps] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setState(EMPTY);
    Promise.all([
      fetchFileSymbols(props.fileId),
      fetchFileDependencies(props.fileId),
      fetchDependencyGraph(props.fileId, "both", 1).catch(() => null),
    ])
      .then(([symbols, dependencies, graph]) => {
        if (cancelled) return;
        setState({
          symbols: symbols.symbols ?? [],
          dependencies: dependencies.dependencies ?? [],
          graph: graph && graph.nodes ? graph : null,
          loading: false,
          error: null,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ ...EMPTY, loading: false, error: "Intelligence de code indisponible." });
      });
    return () => {
      cancelled = true;
    };
  }, [props.fileId]);

  if (state.loading) {
    return (
      <section className={styles.section}>
        <div className={styles.head}>
          <span className={styles.eyebrow}>Intelligence</span>
          <span className={styles.note}>analyse…</span>
        </div>
      </section>
    );
  }
  if (state.error) {
    return (
      <section className={styles.section}>
        <div className={styles.head}>
          <span className={styles.eyebrow}>Intelligence</span>
          <span className={styles.note}>{state.error}</span>
        </div>
      </section>
    );
  }
  const graphNodes = state.graph?.nodes ?? [];
  if (state.symbols.length === 0 && state.dependencies.length === 0) {
    return null;
  }

  return (
    <section className={styles.section}>
      <div className={styles.head}>
        <span className={styles.eyebrow}>Intelligence</span>
        <span className={styles.note}>
          {state.symbols.length} symbole{state.symbols.length > 1 ? "s" : ""} ·{" "}
          {state.dependencies.length} import{state.dependencies.length > 1 ? "s" : ""}
        </span>
      </div>

      {state.symbols.length > 0 ? (
        <>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={openSymbols}
            onClick={() => setOpenSymbols((value) => !value)}
          >
            Symboles
            <span>{openSymbols ? "−" : "+"}</span>
          </button>
          {openSymbols ? (
            <ul className={styles.symbolList}>
              {state.symbols.map((symbol, index) => (
                <li key={symbol.name + "-" + symbol.line + "-" + index}>
                  <button
                    type="button"
                    className={styles.symbol}
                    onClick={() => props.onRevealLine(props.fileId, symbol.line)}
                    title={symbol.signature ?? symbol.name}
                  >
                    <span className={styles.kind}>{symbol.kind}</span>
                    <span className={styles.name}>
                      {symbol.container ? symbol.container + "." : ""}
                      {symbol.name}
                    </span>
                    <span className={styles.line}>L{symbol.line}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      {state.dependencies.length > 0 ? (
        <>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={openDeps}
            onClick={() => setOpenDeps((value) => !value)}
          >
            Dépendances
            <span>{openDeps ? "−" : "+"}</span>
          </button>
          {openDeps ? (
            <ul className={styles.depList}>
              {state.dependencies.map((dependency, index) => (
                <li key={dependency.specifier + "-" + dependency.line + "-" + index}>
                  <span
                    className={
                      styles.dep + " " + (dependency.resolved ? styles.resolved : styles.unresolved)
                    }
                    title={dependencyTitle(dependency)}
                  >
                    <span className={styles.kind}>{dependency.kind}</span>
                    <span className={styles.name}>{dependency.specifier}</span>
                    <span className={styles.line}>L{dependency.line}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      {state.graph && graphNodes.length > 1 ? (
        <MiniGraph graph={state.graph} onReveal={props.onRevealLine} />
      ) : null}
    </section>
  );
}

function dependencyTitle(dependency: Dependency): string {
  const target = dependency.resolved
    ? dependency.toPath ?? dependency.toFileId ?? "résolu"
    : dependency.external
      ? "paquet externe"
      : "non résolu (" + (dependency.reason ?? "inconnu") + ")";
  return (
    dependency.specifier +
    " → " +
    target +
    " · extraction " +
    Math.round(dependency.confidence * 100) +
    " %"
  );
}

function MiniGraph(props: {
  readonly graph: DependencyGraph;
  readonly onReveal: (fileId: string, line: number) => void;
}): ReactNode {
  const layout = useMemo(() => {
    const nodes = props.graph.nodes.slice(0, 12);
    const focus = props.graph.focus;
    const center = { x: 100, y: 78 };
    const others = nodes.filter((node) => node.id !== focus);
    const radius = 56;
    const positions = new Map<string, { x: number; y: number }>();
    positions.set(focus, center);
    others.forEach((node, index) => {
      const angle = (index / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2;
      positions.set(node.id, {
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
      });
    });
    return { nodes, positions, focus };
  }, [props.graph]);

  return (
    <div className={styles.graph}>
      <svg viewBox="0 0 200 156" role="img" aria-label="Graphe de dépendances">
        {props.graph.edges.slice(0, 40).map((edge, index) => {
          const from = layout.positions.get(edge.from);
          const to = layout.positions.get(edge.to);
          if (!from || !to) return null;
          return (
            <line
              key={"e" + index}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              className={edge.resolved ? styles.edge : styles.edgeStale}
            />
          );
        })}
        {layout.nodes.map((node) => {
          const position = layout.positions.get(node.id);
          if (!position) return null;
          const isFocus = node.id === layout.focus;
          return (
            <g
              key={node.id}
              onClick={() => {
                if (node.path && node.id.startsWith("file:")) {
                  props.onReveal(node.id.slice(5), 1);
                }
              }}
              className={styles.nodeGroup}
            >
              <circle
                cx={position.x}
                cy={position.y}
                r={isFocus ? 7 : node.external ? 3.5 : 5}
                className={
                  isFocus ? styles.nodeFocus : node.external ? styles.nodeExternal : styles.node
                }
              />
              <text
                x={position.x}
                y={position.y - (isFocus ? 10 : 8)}
                textAnchor="middle"
                className={styles.label}
              >
                {shortName(node.name)}
              </text>
            </g>
          );
        })}
      </svg>
      <span className={styles.graphNote}>
        Syntaxique · {props.graph.nodes.length} nœud{props.graph.nodes.length > 1 ? "s" : ""}
        {props.graph.truncated ? " · tronqué" : ""}
      </span>
    </div>
  );
}

function shortName(name: string): string {
  if (name.length <= 14) return name;
  return name.slice(0, 12) + "…";
}