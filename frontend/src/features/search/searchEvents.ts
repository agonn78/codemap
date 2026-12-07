export const SEARCH_STEP_EVENT = "codemap:search-step";

/** Asks the search bar to move its active result, without opening the browser find bar. */
export function dispatchSearchStep(step: 1 | -1): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<number>(SEARCH_STEP_EVENT, { detail: step }));
}
