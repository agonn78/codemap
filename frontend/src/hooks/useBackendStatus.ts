import { useEffect, useState } from "react";
import { fetchHealth } from "../services/api";

export type BackendState = "checking" | "online" | "offline";

export interface RealtimeEvent {
  readonly type: string;
  readonly payload?: unknown;
  readonly sequence: number;
}

export interface BackendStatus {
  readonly state: BackendState;
  readonly version: string | null;
  readonly events: number;
  readonly lastEvent: RealtimeEvent | null;
  readonly epoch: number;
}

const RETRY_DELAY_MS = 10_000;

type RealtimeListener = (event: RealtimeEvent) => void;
const realtimeListeners = new Set<RealtimeListener>();

/** Subscribes to raw realtime events without creating a second WebSocket. */
export function subscribeRealtime(listener: RealtimeListener): () => void {
  realtimeListeners.add(listener);
  return () => {
    realtimeListeners.delete(listener);
  };
}

export function useBackendStatus(): BackendStatus {
  const [status, setStatus] = useState<BackendStatus>({
    state: "checking",
    version: null,
    events: 0,
    lastEvent: null,
    epoch: 0,
  });

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    let eventCount = 0;
    let sequence = 0;
    let epoch = 0;

    const scheduleCheck = (): void => {
      if (disposed) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), RETRY_DELAY_MS);
    };

    const openSocket = (): void => {
      if (disposed || socket) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      try {
        socket = new WebSocket(protocol + "//" + window.location.host + "/ws");
      } catch {
        socket = null;
        scheduleCheck();
        return;
      }

      socket.addEventListener("open", () => {
        if (disposed) return;
        epoch += 1;
        setStatus((current) => ({ ...current, state: "online", epoch }));
      });
      socket.addEventListener("message", (message) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(String(message.data)) as { type?: string; payload?: unknown };
          if (!payload.type) return;
          if (payload.type !== "hello") {
            eventCount += 1;
          }
          sequence += 1;
          const event: RealtimeEvent = {
            type: payload.type ?? "unknown",
            payload: payload.payload,
            sequence,
          };
          setStatus((current) => ({
            ...current,
            state: "online",
            events: eventCount,
            lastEvent: event,
          }));
          for (const listener of realtimeListeners) {
            try {
              listener(event);
            } catch {
              // An observer must never break the realtime channel.
            }
          }
        } catch {
          // Malformed events must not break the visualization.
        }
      });
      socket.addEventListener("close", () => {
        socket = null;
        if (disposed) return;
        setStatus((current) => ({ ...current, state: "offline" }));
        scheduleCheck();
      });
      socket.addEventListener("error", () => {
        socket?.close();
      });
    };

    const check = async (): Promise<void> => {
      try {
        const health = await fetchHealth();
        if (disposed) return;
        setStatus((current) => ({
          ...current,
          state: "online",
          version: health.version,
        }));
        openSocket();
      } catch {
        if (disposed) return;
        setStatus((current) => ({ ...current, state: "offline", version: null }));
        scheduleCheck();
      }
    };

    void check();

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (socket) {
        socket.close();
        socket = null;
      }
    };
  }, []);

  return status;
}
