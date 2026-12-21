import express from 'express';
import { join } from 'node:path';
import { readAuthConfig } from './auth/config.js';
import { createAuth } from './auth/router.js';
import * as db from './db/connection.js';
import { crawlerAuth } from './middleware/crawlerAuth.js';
import { insideOnly, securityHeaders } from './middleware/headers.js';
import { sameOrigin } from './middleware/sameOrigin.js';
import { oauthCallback } from './crawlers/oauth.js';
import { coachRouter } from './routes/coach.js';
import { crawlersRouter } from './routes/crawlers.js';
import { readMcpConfig } from './mcp/auth.js';
import { assistantsRouter, mcpRouter } from './mcp/router.js';
import { dataRouter } from './routes/data.js';
import { measurementsRouter } from './routes/measurements.js';
import { guideRouter } from './routes/guide.js';
import { notesRouter } from './routes/notes.js';
import { preferencesRouter } from './routes/preferences.js';
import { ingestRouter } from './routes/ingest.js';
import { statusRouter } from './routes/status.js';
import { workerRouter } from './routes/worker.js';

const UI_DIR = process.env.UI_DIR || join(import.meta.dirname, '../public');

export function createApp() {
  const app = express();
  const authConfig = readAuthConfig();
  const auth = createAuth(authConfig);
  const mcp = readMcpConfig(authConfig);
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });
  // For the workers: needs the API key.
  app.use('/api/ingest', insideOnly, crawlerAuth(), ingestRouter());
  app.use('/api/worker', insideOnly, crawlerAuth(), workerRouter());
  app.use('/api/status', insideOnly, crawlerAuth(), statusRouter());
  // For the GUI. Open to everyone who can reach this port unless AUTH_ENABLED is true.
  app.use('/api/auth', sameOrigin, auth.router);
  app.use('/api/crawlers', oauthCallback(authConfig.baseUrl, auth.requireUser));
  app.use('/api/crawlers', sameOrigin, auth.requireUser, crawlersRouter(authConfig.baseUrl));
  app.use('/api/data', sameOrigin, auth.requireUser, dataRouter());
  app.use('/api/notes', sameOrigin, auth.requireUser, notesRouter());
  app.use('/api/coach', sameOrigin, auth.requireUser, coachRouter());
  app.use('/api/guide', sameOrigin, auth.requireUser, guideRouter());
  app.use('/api/measurements', sameOrigin, auth.requireUser, measurementsRouter());
  app.use('/api/preferences', sameOrigin, auth.requireUser, preferencesRouter());
  app.use('/api/assistants', sameOrigin, auth.requireUser, assistantsRouter(mcp));
  // For AI assistants: needs a token from the identity provider.
  app.use(mcpRouter(mcp));
  app.use(express.static(UI_DIR));
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  // Log the message only: a Postgres error's detail can contain health data.
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error('Request failed:', err.code || '', err.message);
    res.status(status).json({ error: status >= 500 && !err.explain ? 'Internal error' : err.message });
  });
  return app;
}
