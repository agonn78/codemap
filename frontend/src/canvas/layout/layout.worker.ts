import { IncrementalTreemapLayoutStrategy } from "./IncrementalTreemapLayoutStrategy";
import {
  LAYOUT_PROTOCOL_VERSION,
  datasetFromPayload,
  serializeLayout,
  type LayoutRequestMessage,
} from "./layoutProtocol";

interface WorkerScope {
  onmessage: ((event: MessageEvent<LayoutRequestMessage>) => void) | null;
  postMessage: (message: unknown) => void;
}

const scope = self as unknown as WorkerScope;
const strategy = new IncrementalTreemapLayoutStrategy();

scope.onmessage = (event) => {
  const message = event.data;
  if (!message || message.type !== "layout.request") return;
  if (message.version !== LAYOUT_PROTOCOL_VERSION) {
    scope.postMessage({
      type: "layout.error",
      version: LAYOUT_PROTOCOL_VERSION,
      requestId: message.requestId,
      message: "Unsupported layout protocol version",
    });
    return;
  }
  try {
    const layout = strategy.compute(datasetFromPayload(message.dataset));
    scope.postMessage({
      type: "layout.result",
      version: LAYOUT_PROTOCOL_VERSION,
      requestId: message.requestId,
      layout: serializeLayout(layout),
    });
  } catch (error) {
    scope.postMessage({
      type: "layout.error",
      version: LAYOUT_PROTOCOL_VERSION,
      requestId: message.requestId,
      message: error instanceof Error ? error.message : "Layout failed",
    });
  }
};
