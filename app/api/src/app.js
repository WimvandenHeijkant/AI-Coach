import express from 'express';
import * as db from './db/connection.js';
import { crawlerAuth } from './middleware/crawlerAuth.js';
import { ingestRouter } from './routes/ingest.js';
import { statusRouter } from './routes/status.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });
  // Everything below needs the API key. User sign-in comes with the UI.
  app.use('/api', crawlerAuth());
  app.use('/api/ingest', ingestRouter());
  app.use('/api/status', statusRouter());
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  // Log the message only: a Postgres error's detail can contain health data.
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error('Request failed:', err.code || '', err.message);
    res.status(status).json({ error: status >= 500 ? 'Internal error' : err.message });
  });
  return app;
}
