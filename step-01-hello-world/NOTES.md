https://learn-mcp-step-01.zeeshanabas.workers.dev/mcp

# Step 01 notes

This is a minimal remote MCP server for Stockroom. It exposes two tools from a Cloudflare Worker at `/mcp`: `greet` takes a required `name` and returns a greeting, and `get_time` takes an optional IANA `timezone` and returns the current time. The server is public and has no authentication yet, so anyone with the URL can call its tools.

## How I built it

I used TypeScript 7 only for type checking, with `noEmit` in `tsconfig.json`. Wrangler bundles the Worker with esbuild. The config uses `moduleResolution: "bundler"` and `isolatedModules`, and types come from `wrangler types` plus `@types/node`. The Worker is named `learn-mcp-step-01` and its `compatibility_date` is `2026-11-28`, with no `nodejs_compat` flag.

The MCP handler is created once at module level with `createMcpHandler(createServer, { route: "/mcp" })`. The `createServer` factory builds a fresh `McpServer` and registers the tools for each request. I did not put request data or tool state in module scope. This matters because the 2026-07-28 MCP spec is stateless: any Worker instance should be able to answer any request, and concurrent users must not receive each other's responses.

## How to run it locally

From `step-01-hello-world/`:

```bash
npm install
npm run dev -- --port 8787
```

The local MCP endpoint is `http://127.0.0.1:8787/mcp`. A plain `GET` returns `405`, which is expected for an MCP POST endpoint.

## How to test it

Run both of these from `step-01-hello-world/`:

```bash
npm run typecheck
npm test
```

`npm test` uses Vitest and the Cloudflare Workers test pool. It sends 20 concurrent `tools/call` requests to `greet` with different names and checks that every response contains its own name. This proves the server keeps no state between requests and does not mix concurrent callers together.

I also checked the local server with the MCP Inspector CLI:

```bash
npx @modelcontextprotocol/inspector@latest --cli http://127.0.0.1:8787/mcp --method tools/list
npx @modelcontextprotocol/inspector@latest --cli http://127.0.0.1:8787/mcp --method tools/call --tool-name greet --tool-arg name=Stockroom
npx @modelcontextprotocol/inspector@latest --cli http://127.0.0.1:8787/mcp --method tools/call --tool-name get_time --tool-arg timezone=Europe/London
```

The tool list showed `greet` and `get_time`. `greet` returned `Hello, Stockroom!`, and `get_time` returned a formatted time for `Europe/London`.

## How I deployed it

I logged in with Wrangler, registered a `workers.dev` subdomain, then ran:

```bash
npm run deploy
```

Wrangler published the Worker as `learn-mcp-step-01` and returned the live URL at the top of this file. I checked the deployed endpoint with the Inspector CLI, and `tools/list` returned both tools.

## How to connect the clients

In claude.ai and Claude Desktop, add a custom connector named `Stockroom Hello` with the live URL as the server URL and **No sign-in** as authentication. In ChatGPT Plugins, add a custom MCP server with the same URL and **No authentication**. In each chat, turn the connector or plugin on before testing.

Test prompts:

- Claude: `Use the Stockroom Hello connector's greet tool with name "Stockroom". Do not use any other tools.`
- ChatGPT: `@Stockroom Hello Use the "greet" tool with {"name":"Stockroom"}. Do not use any other tools.`

Save screenshots of those tool calls as `claude.png` and `chatgpt.png` in this folder before committing the step.
