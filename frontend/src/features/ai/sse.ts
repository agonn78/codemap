export interface SSEMessage {
  readonly event: string;
  readonly data: string;
}

/**
 * Minimal Server-Sent Events parser. It accepts arbitrary chunk boundaries and
 * CRLF, and ignores comments. The callback may throw to stop the stream.
 */
export function createSSEParser(onMessage: (message: SSEMessage) => void): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let buffer = "";
  const emit = (block: string): void => {
    let event = "message";
    const data: string[] = [];
    for (const rawLine of block.split("\n")) {
      if (!rawLine || rawLine.startsWith(":")) continue;
      const separator = rawLine.indexOf(":");
      const field = separator < 0 ? rawLine : rawLine.slice(0, separator);
      let value = separator < 0 ? "" : rawLine.slice(separator + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (data.length > 0) onMessage({ event, data: data.join("\n") });
  };
  const drain = (): void => {
    buffer = buffer.replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      if (block.trim()) emit(block);
      boundary = buffer.indexOf("\n\n");
    }
  };
  return {
    push(chunk: string): void {
      buffer += chunk;
      drain();
    },
    flush(): void {
      if (buffer.trim()) emit(buffer.replace(/\r\n/g, "\n"));
      buffer = "";
    },
  };
}
