import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

type ToolDefinition = {
  name: string;
  title?: string;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
  };
};

type ToolCallResponse = {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
    tools?: ToolDefinition[];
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
    if (!last) throw new Error("SSE response contained no JSON-RPC result");
    return JSON.parse(last) as ToolCallResponse;
  }

  return JSON.parse(body) as ToolCallResponse;
}

function expectTextAndStructuredContent(response: ToolCallResponse) {
  expect(response.error).toBeUndefined();
  expect(response.result?.content?.[0]?.type).toBe("text");
  const text = response.result?.content?.[0]?.text ?? "";
  expect(text.length).toBeGreaterThan(0);
  expect(text.length).toBeLessThan(200);
  expect(response.result?.structuredContent).toBeTypeOf("object");
  expect(Object.keys(response.result?.structuredContent ?? {}).length).toBeGreaterThan(0);
}

async function listTools() {
  const response = await exports.default.fetch(
    new Request("https://example.com/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/list",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 99,
        method: "tools/list",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "stateless-test", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
  );
  expect(response.status).toBe(200);
  return readToolCallResponse(response);
}

async function callTool(name: string, args: Record<string, unknown>, id: number) {
  const response = await exports.default.fetch(
    new Request("https://example.com/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/call",
        "Mcp-Name": name,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name,
          arguments: args,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "stateless-test", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
  );
  expect(response.status).toBe(200);
  return readToolCallResponse(response);
}

describe("notes MCP tools", () => {
  it("returns a text summary and structured content from every tool", async () => {
    const create = await callTool("create_note", { title: "Karachi Foods", body: "Called Ali, wants price list Friday." }, 1);
    expectTextAndStructuredContent(create);
    const note = create.result?.structuredContent?.note as { id: string; title: string } | undefined;
    expect(note?.id).toBeTruthy();
    expect(note?.title).toBe("Karachi Foods");

    const list = await callTool("list_notes", { query: "Karachi", limit: 10 }, 2);
    expectTextAndStructuredContent(list);
    const notes = list.result?.structuredContent?.notes as Array<{ id: string }> | undefined;
    expect(notes?.some((n) => n.id === note?.id)).toBe(true);

    const get = await callTool("get_note", { id: note!.id }, 3);
    expectTextAndStructuredContent(get);
    expect((get.result?.structuredContent?.note as { id: string }).id).toBe(note!.id);

    const del = await callTool("delete_note", { id: note!.id }, 4);
    expectTextAndStructuredContent(del);
    expect(del.result?.structuredContent?.deleted).toBe(true);

    const missing = await callTool("get_note", { id: note!.id }, 5);
    expect(missing.result?.isError).toBe(true);
    expect(missing.result?.content?.[0]?.type).toBe("text");
    expect(missing.result?.content?.[0]?.text).toContain("list_notes");
    expect(missing.result?.structuredContent?.error).toBe("note_not_found");
    expect(missing.result?.structuredContent?.nextStep).toBe("list_notes");

    expect(env.NOTES).toBeDefined();
  });

  it("returns a recoverable tool error for invalid input", async () => {
    const missingId = await callTool("get_note", {}, 6);
    expect(missingId.error).toBeUndefined();
    expect(missingId.result?.isError).toBe(true);
    expect(missingId.result?.content?.[0]?.text).toContain("list_notes");

    const longId = await callTool("get_note", { id: "x".repeat(101) }, 7);
    expect(longId.result?.isError).toBe(true);
    expect(longId.result?.content?.[0]?.text).toContain("list_notes");

    const blankTitle = await callTool("create_note", { title: "   ", body: "Details" }, 8);
    expect(blankTitle.result?.isError).toBe(true);
    expect(blankTitle.result?.content?.[0]?.text).toContain("Provide a title");

    const badOrder = await callTool("list_notes", { order: "sideways" }, 9);
    expect(badOrder.result?.isError).toBe(true);
    expect(badOrder.result?.content?.[0]?.text).toContain("order must be asc or desc");
  });

  it("advertises read-only and destructive hints in tools/list", async () => {
    const listed = await listTools();
    const tools = listed.result?.tools ?? [];
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    expect(byName.size).toBe(4);
    for (const name of ["list_notes", "get_note"]) {
      expect(byName.get(name)?.title).toBeTruthy();
      expect(byName.get(name)?.annotations?.readOnlyHint).toBe(true);
      expect(byName.get(name)?.annotations?.destructiveHint).toBe(false);
    }
    expect(byName.get("create_note")?.annotations?.readOnlyHint).toBe(false);
    expect(byName.get("create_note")?.annotations?.destructiveHint).toBe(false);
    expect(byName.get("delete_note")?.annotations?.readOnlyHint).toBe(false);
    expect(byName.get("delete_note")?.annotations?.destructiveHint).toBe(true);
  });
});
