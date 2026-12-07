export type ZoomKeyAction = "in" | "out";

/** Maps keyboard keys to a discrete zoom action. */
export function zoomActionForKey(key: string): ZoomKeyAction | null {
  switch (key) {
    case "+":
    case "=":
    case "PageUp":
      return "in";
    case "-":
    case "PageDown":
      return "out";
    default:
      return null;
  }
}
