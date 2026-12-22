// The Crawlers page: settings, sign-in, run, stop and progress.
import express, { Router } from 'express';
import * as db from '../db/connection.js';
import { validateConfig } from '../crawlers/config.js';
import { authorizeUrl } from '../crawlers/oauth.js';
import { appPending, clearLogin, offerApp, loginState, requestLogin, submitCode } from '../crawlers/logins.js';
import { importExport } from '../trainingPeaks.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

async function load(source) {
  const row = await db.queryOne('SELECT * FROM "Crawlers" WHERE source = $1', [source]);
  if (!row) throw fail(404, 'Unknown crawler');
  return row;
}

const running = (source) =>
  db.queryOne(`SELECT * FROM "SyncRuns" WHERE source = $1 AND status = 'running'`, [source]);

export function crawlersRouter(baseUrl) {
  const router = Router();
  // The history of TrainingPeaks: its Workout Summary export, one CSV at a time.
  router.post('/trainingpeaks/import', express.json({ limit: '20mb' }), async (req, res) => {
    const csv = req.body?.csv;
    if (typeof csv !== 'string' || !csv.trim()) throw fail(400, 'Choose a CSV file.');
    res.json(await importExport(csv));
  });
  router.use(express.json());

  router.get('/', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT c.*, s.name, c."lastSeenAt" > now() - interval '2 minutes' AS online,
              (SELECT to_jsonb(r) FROM "SyncRuns" r WHERE r.source = c.source AND NOT r.quick ORDER BY id DESC LIMIT 1) AS "lastRun",
              (SELECT to_jsonb(r) FROM "SyncRuns" r WHERE r.source = c.source AND r.quick ORDER BY id DESC LIMIT 1) AS "lastQuick"
       FROM "Crawlers" c JOIN "Sources" s ON s.id = c.source ORDER BY s.name`);
    res.json(rows.map((row) => ({ ...row, login: loginState(row.source), appPending: appPending(row.source) })));
  });

  router.get('/:source/details', async (req, res) => {
    const { source } = req.params;
    const [kinds, runs, size] = await Promise.all([
      db.query(`SELECT kind, count(*) FILTER (WHERE status = 'ok')::int AS ok,
                  count(*) FILTER (WHERE status = 'error')::int AS error,
                  min(day) FILTER (WHERE status = 'ok')::text AS "firstDay",
                  max(day) FILTER (WHERE status = 'ok')::text AS "lastDay",
                  max("lastError") AS "exampleError"
                FROM "RawRecords" WHERE source = $1 GROUP BY kind ORDER BY kind`, [source]),
      db.query('SELECT * FROM "SyncRuns" WHERE source = $1 AND NOT quick ORDER BY id DESC LIMIT 10', [source]),
      db.queryOne('SELECT pg_size_pretty(pg_database_size(current_database())) AS size'),
    ]);
    res.json({ kinds: kinds.rows, runs: runs.rows, databaseSize: size.size });
  });

  router.put('/:source/config', async (req, res) => {
    const { source } = req.params;
    const config = validateConfig(req.body, (await load(source)).manifest);
    // Plan the next run from the start of the last one. During a run this is set when it ends.
    await db.query(
      `UPDATE "Crawlers" SET config = $2, "nextRunAt" = CASE WHEN "nextRunAt" IS NULL THEN NULL ELSE
         GREATEST(now(), (SELECT max("startedAt") FROM "SyncRuns" WHERE source = $1) + $3 * interval '1 hour') END
       WHERE source = $1`, [source, JSON.stringify(config), config.intervalHours]);
    res.json(config);
  });

  router.post('/:source/run', async (req, res) => {
    const { source } = req.params;
    if ((await load(source)).connection === 'disconnected') throw fail(409, 'Connect the account first');
    if (await running(source)) throw fail(409, 'A sync is already running');
    await db.query('UPDATE "Crawlers" SET "runRequested" = true WHERE source = $1', [source]);
    res.json({ ok: true });
  });

  router.post('/:source/stop', async (req, res) => {
    await db.query(`UPDATE "SyncRuns" SET "stopRequested" = true WHERE source = $1 AND status = 'running'`,
      [req.params.source]);
    await db.query('UPDATE "Crawlers" SET "runRequested" = false WHERE source = $1', [req.params.source]);
    res.json({ ok: true });
  });

  router.post('/:source/login', async (req, res) => {
    const { source } = req.params;
    if ((await load(source)).manifest.login?.type === 'url') {
      // a secret address, such as a calendar feed: handed to the worker once, which checks and keeps it
      const url = String(req.body?.url ?? '').trim();
      if (!/^(https|webcal):\/\/[^\s]{8,500}$/i.test(url)) throw fail(400, 'Paste the whole address, starting with webcal:// or https://');
      if (await running(source)) throw fail(409, 'Stop the running sync first');
      requestLogin(source, { url });
      return res.json({ ok: true });
    }
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      throw fail(400, 'E-mail and password are required');
    }
    await load(source);
    if (await running(source)) throw fail(409, 'Stop the running sync first');
    requestLogin(source, { email: email.trim(), password });
    res.json({ ok: true });
  });

  // The app at the source that this copy uses to sign in. The worker keeps it; it is not stored here.
  router.put('/:source/app', async (req, res) => {
    const { source } = req.params;
    if ((await load(source)).manifest.login?.type !== 'oauth') throw fail(400, 'This source does not use an app');
    const [clientId, clientSecret] = ['clientId', 'clientSecret'].map((k) => String(req.body?.[k] ?? '').trim());
    if (![clientId, clientSecret].every((v) => /^[\w.~-]{8,200}$/.test(v))) throw fail(400, 'Enter the client ID and the secret, without spaces');
    if (await running(source)) throw fail(409, 'Stop the running sync first');
    offerApp(source, { clientId, clientSecret });
    res.json({ ok: true });
  });

  // For a source with its own sign-in page: where to send the browser.
  router.post('/:source/login/start', async (req, res) => {
    const { source } = req.params;
    const { login } = (await load(source)).manifest;
    if (login?.type !== 'oauth') throw fail(400, 'This source signs in with an e-mail and password');
    if (!login.clientId || appPending(source)) throw fail(409, 'Enter the client ID and secret first');
    if (!baseUrl) throw fail(409, 'Set PUBLIC_BASE_URL in .env first');
    if (await running(source)) throw fail(409, 'Stop the running sync first');
    res.json({ url: authorizeUrl(baseUrl, source, login) });
  });

  router.post('/:source/login/code', (req, res) => {
    const code = String(req.body?.code ?? '').trim();
    if (!/^\w{4,10}$/.test(code)) throw fail(400, 'Enter the code from Garmin');
    if (!submitCode(req.params.source, code)) throw fail(409, 'This sign-in has expired, start again');
    res.json({ ok: true });
  });

  router.delete('/:source/login', (req, res) => {
    clearLogin(req.params.source);
    res.json({ ok: true });
  });

  // Forgets the session. Data that was already fetched stays.
  router.post('/:source/disconnect', async (req, res) => {
    const { source } = req.params;
    if (await running(source)) throw fail(409, 'Stop the running sync first');
    await db.query(`UPDATE "Crawlers" SET connection = 'disconnected', "accountName" = NULL,
                      "runRequested" = false, "nextRunAt" = NULL WHERE source = $1`, [source]);
    res.json({ ok: true });
  });

  return router;
}
