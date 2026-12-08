import { describe, expect, it } from "vitest";
import { createSSEParser, type SSEMessage } from "./sse";

describe("SSE parser", () => {
  it("handles split chunks and multiple events", () => {
    const messages: SSEMessage[] = [];
    const parser = createSSEParser((message) => messages.push(message));
    parser.push("event: meta\ndata: {\"a\":1}\n\n");
    parser.push("event: tok");
    const nl = String.fromCharCode(10);
    parser.push("en" + nl + 'data: {"text":"bonjour"}' + nl + nl);
    parser.flush();
    expect(messages).toEqual([
      { event: "meta", data: "{\"a\":1}" },
      { event: "token", data: "{\"text\":\"bonjour\"}" },
    ]);
  });

  it("supports CRLF and multi-line data", () => {
    const messages: SSEMessage[] = [];
    const parser = createSSEParser((message) => messages.push(message));
    parser.push("event: token\r\ndata: ligne 1\r\ndata: ligne 2\r\n\r\n");
    expect(messages).toEqual([{ event: "token", data: "ligne 1\nligne 2" }]);
  });
});
