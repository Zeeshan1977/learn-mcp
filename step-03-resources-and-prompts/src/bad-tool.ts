import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadGet(server: McpServer): void {
  server.registerTool(
    "get",
    {
      inputSchema: {
        q: z.string().optional(),
        id: z.string().optional(),
      },
    },
    async ({ q }) => {
      if (!q) throw new Error("bad input");
      return {
        content: [{ type: "text" as const, text: `result: ${q}` }],
      };
    },
  );
}
