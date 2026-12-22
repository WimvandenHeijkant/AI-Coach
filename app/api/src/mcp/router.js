// The MCP endpoint: Streamable HTTP without sessions, so every request stands alone.
import express, { Router } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as db from '../db/connection.js';
import { mcpAuth, METADATA_PATH, protectedResource } from './auth.js';
import { INSTRUCTIONS, TOOLS } from './tools.js';

async function record(call) {
  const args = JSON.stringify(call.args ?? {});
  try {
    await db.query(`INSERT INTO "McpCalls" ("userName", client, tool, arguments, ok, "durationMs") VALUES ($1, $2, $3, $4, $5, $6)`,
      [call.user, call.client?.slice(0, 200), call.tool, args.length > 4000 ? null : args, call.ok, call.ms]);
  } catch (err) {
    console.error('MCP log failed:', err.message);   // must not break the answer
  }
}

// Who wrote a note, as far as the client tells us.
const assistant = (client) => (/openai|chatgpt/i.test(client) ? 'ChatGPT' : /claude|anthropic/i.test(client) ? 'Claude' : 'AI assistant');

export function createServer({ user, client, log = record }) {
  const server = new McpServer({ name: 'ai-coach', title: 'AI Coach', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  for (const tool of TOOLS) {
    server.registerTool(tool.name, {
      title: tool.title, description: tool.description, inputSchema: tool.input,
      annotations: { readOnlyHint: !tool.writes, destructiveHint: Boolean(tool.replaces), openWorldHint: Boolean(tool.outside) },
    }, async (args) => {
      const started = Date.now();
      const done = (ok) => log({ user: user?.name, client, tool: tool.name, args: tool.logged?.(args) ?? args, ok, ms: Date.now() - started });
      try {
        const result = await tool.run(args, { by: assistant(client) });
        await done(true);
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (err) {
        await done(false);
        if (!err.explain) console.error(`MCP tool ${tool.name} failed:`, err.code || '', err.message);
        return { isError: true, content: [{ type: 'text', text: err.explain ? err.message : 'The tool failed on the server. Try again, or ask for less.' }] };
      }
    });
  }
  return server;
}

export function mcpRouter(config, options) {
  const router = Router();
  if (!config.enabled) return router;   // then /mcp does not exist
  router.get([METADATA_PATH, `${METADATA_PATH}/mcp`], (_req, res) => res.json(protectedResource(config)));
  router.post('/mcp', mcpAuth(config, options?.verify), express.json({ limit: '1mb' }), async (req, res) => {
    const server = createServer({ user: req.user, client: req.get('user-agent'), ...options });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  router.all('/mcp', mcpAuth(config, options?.verify), (_req, res) => res.status(405).set('Allow', 'POST').json({ error: 'Use POST' }));
  return router;
}

// For the GUI: how to connect, and what was asked.
export function assistantsRouter(config) {
  const router = Router();
  router.get('/', async (_req, res) => {
    const { rows } = await db.query(`SELECT id, "calledAt", "userName", client, tool, arguments, ok, "durationMs"
                                     FROM "McpCalls" ORDER BY id DESC LIMIT 50`);
    res.json({ enabled: config.enabled, resource: config.resource, issuer: config.issuer ?? null, clientId: config.clientId ?? null,
      tools: TOOLS.map(({ name, title }) => ({ name, title })), calls: rows });
  });
  return router;
}
