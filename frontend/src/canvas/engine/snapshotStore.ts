import { useSyncExternalStore } from "react";
import type { MapSnapshot } from "../../types";

/**
 * Camera snapshots are published outside React's render path. Only the small
 * HUD/minimap/diagnostics components subscribe, so a 4 Hz snapshot can never
 * re-render the whole application while the map is moving.
 */
export class MapSnapshotStore {
  private value: MapSnapshot | null = null;
  private readonly listeners = new Set<() => void>();

  readonly getSnapshot = (): MapSnapshot | null => this.value;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: MapSnapshot): void {
    if (this.value === next) return;
    this.value = next;
    for (const listener of this.listeners) listener();
  }

  reset(): void {
    if (this.value === null) return;
    this.value = null;
    for (const listener of this.listeners) listener();
  }
}

export function useMapSnapshot(store: MapSnapshotStore): MapSnapshot | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
