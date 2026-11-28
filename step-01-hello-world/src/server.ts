import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function createServer(): McpServer {
  const server = new McpServer({
    name: "stockroom-hello-world",
    version: "1.0.0",
  });

  server.registerTool(
    "greet",
    {
      description: "Return a friendly greeting for a person or team name.",
      inputSchema: {
        name: z.string().min(1).max(200).describe("Name to greet"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}!`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      description: "Return the current time in an IANA time zone. Omit the time zone to use UTC.",
      inputSchema: {
        timezone: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("IANA time zone, for example Europe/London"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const timeZone = timezone ?? "UTC";

      try {
        const time = new Intl.DateTimeFormat("en-GB", {
          timeZone,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(new Date());

        return {
          content: [{ type: "text", text: `The current time in ${timeZone} is ${time}.` }],
          structuredContent: { timeZone, time },
        };
      } catch {
        return {
          content: [
            {
              type: "text",
              text: `Unknown IANA time zone "${timeZone}". Use a name such as Europe/London.`,
            },
          ],
          structuredContent: { error: "unknown_timezone", timeZone },
          isError: true,
        };
      }
    },
  );

  return server;
}
