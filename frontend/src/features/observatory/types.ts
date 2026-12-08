export interface ObservatoryAgent {
  readonly id: string;
  readonly name: string;
  readonly color: string;
}

export type LiveEventKind = "modified" | "created" | "deleted" | "baseline";

export interface LiveEvent {
  readonly id: string;
  readonly seq: number;
  readonly at: number;
  readonly agentId: string;
  readonly agentName: string;
  readonly agentColor: string;
  readonly fileId: string;
  readonly name: string;
  readonly path: string;
  readonly kind: LiveEventKind;
  readonly before: string | null;
  readonly after: string | null;
  readonly patch: string | null;
  readonly added: number;
  readonly deleted: number;
  readonly truncated: boolean;
}

export interface ObservatorySession {
  readonly id: string;
  readonly projectId: string;
  readonly startedAt: number;
  readonly agents: readonly ObservatoryAgent[];
  readonly activeAgentId: string;
}

export const AGENT_COLORS = [
  "#8ab4ff",
  "#5fd6a6",
  "#f0b45a",
  "#d98cff",
  "#ff7b8a",
  "#7ad9f5",
] as const;
