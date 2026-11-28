import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

type ToolCallResponse = {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: { greeting?: string };
  };
  error?: { message?: string };
};

async function readToolCallResponse(response: Response): Promise<ToolCallResponse> {
  const contentType = response.headers.get("content-type") ?? "";
  const body = await response.text();

  if (contentType.includes("text/event-stream")) {
    const messages = body
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => line.slice("data: ".length));
    const last = messages[messages.length - 1];

    if (!last) {
      throw new Error("SSE response contained no JSON-RPC result");
    }

    return JSON.parse(last) as ToolCallResponse;
  }

  return JSON.parse(body) as ToolCallResponse;
}

describe("stateless MCP handler", () => {
  it("keeps 20 concurrent greet calls isolated", async () => {
    const names = Array.from({ length: 20 }, (_, index) => `Learner ${index + 1}`);

    const results = await Promise.all(
      names.map(async (name, index) => {
        const response = await exports.default.fetch(
          new Request("https://example.com/mcp", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
              "MCP-Protocol-Version": "2026-07-28",
              "Mcp-Method": "tools/call",
              "Mcp-Name": "greet",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: index + 1,
              method: "tools/call",
              params: {
                name: "greet",
                arguments: { name },
                _meta: {
                  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                  "io.modelcontextprotocol/clientInfo": {
                    name: "stateless-test",
                    version: "1.0.0",
                  },
                  "io.modelcontextprotocol/clientCapabilities": {},
                },
              },
            }),
          }),
        );

        expect(response.status).toBe(200);

        const payload = await readToolCallResponse(response);
        expect(payload.error).toBeUndefined();

        return {
          name,
          greeting: payload.result?.structuredContent?.greeting,
          text: payload.result?.content?.find((block) => block.type === "text")?.text,
        };
      }),
    );

    for (const result of results) {
      expect(result.greeting).toBe(`Hello, ${result.name}!`);
      expect(result.text).toBe(`Hello, ${result.name}!`);
    }

    expect(new Set(results.map((result) => result.greeting)).size).toBe(names.length);
  });
});
