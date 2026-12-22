// Write side, used by the crawlers.
import express, { Router } from 'express';
import { createHash } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkCoach } from '../coach.js';
import { choreWaiting } from '../coachWorkouts.js';
import * as db from '../db/connection.js';

const FILES_DIR = process.env.FILES_DIR || '/data/files';
const SAFE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;   // path segments: no slashes, no leading dot
const FINISHED = ['completed', 'stopped', 'rate_limited', 'auth_required', 'failed'];

// An empty or failed answer never replaces data we already have.
const UPSERT = `
  INSERT INTO "RawRecords" AS r (source, kind, key, day, status, payload, hash, attempts, "lastError")
  SELECT $1, x.kind, x.key, x.day, x.status, x.payload, x.hash,
         CASE WHEN x.status = 'error' THEN 1 ELSE 0 END, x.error
  FROM jsonb_to_recordset($2::jsonb)
       AS x(kind text, key text, day date, status text, payload jsonb, hash text, error text)
  ON CONFLICT (source, kind, key) DO UPDATE SET
    day         = COALESCE(excluded.day, r.day),
    status      = CASE WHEN r.status = 'ok' THEN 'ok' ELSE excluded.status END,
    payload     = CASE WHEN excluded.status = 'ok' OR (excluded.status = 'empty' AND r.status <> 'ok')
                       THEN excluded.payload ELSE r.payload END,
    hash        = CASE WHEN excluded.status = 'ok' OR (excluded.status = 'empty' AND r.status <> 'ok')
                       THEN excluded.hash ELSE r.hash END,
    "changedAt" = CASE WHEN excluded.status = 'ok' AND excluded.hash IS DISTINCT FROM r.hash
                       THEN now() ELSE r."changedAt" END,
    attempts    = CASE WHEN excluded.status = 'error' THEN r.attempts + 1 ELSE 0 END,
    "lastError" = excluded."lastError",
    "fetchedAt" = CASE WHEN excluded.status = 'error' AND r.status <> 'error'
                       THEN r."fetchedAt" ELSE now() END`;

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

export function ingestRouter() {
  const router = Router();

  // What we already have, so a crawler can skip it.
  router.get('/state', async (req, res) => {
    const { rows } = await db.query(
      `SELECT key, status, hash, attempts, "fetchedAt" FROM "RawRecords"
       WHERE source = $1 AND kind = $2`, [req.query.source, req.query.kind]);
    res.json(rows);
  });

  router.post('/records', express.json({ limit: '64mb' }), async (req, res) => {
    const { source, records } = req.body ?? {};
    if (!source || !Array.isArray(records)) throw badRequest('source and records are required');
    if (records.some((r) => !r.kind || !r.key || !r.status)) throw badRequest('each record needs kind, key and status');
    await db.query(UPSERT, [source, JSON.stringify(records)]);
    res.json({ stored: records.length });
  });

  // Stores the bytes under FILES_DIR/<source>/<kind>/ and a record describing them.
  router.post('/files', express.raw({ type: () => true, limit: '256mb' }), async (req, res) => {
    const { source, kind, key, ext, day } = req.query;
    if (![source, kind, key, ext].every((s) => typeof s === 'string' && SAFE.test(s))) {
      throw badRequest('source, kind, key and ext must be simple names');
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest('empty file');
    const dir = join(FILES_DIR, source, kind);
    const name = `${key}.${ext}`;
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `.${name}.tmp`), req.body);
    await rename(join(dir, `.${name}.tmp`), join(dir, name));
    const hash = createHash('sha256').update(req.body).digest('hex');
    const payload = { path: `${source}/${kind}/${name}`, size: req.body.length, sha256: hash };
    await db.query(UPSERT, [source, JSON.stringify([{ kind, key, day: day || null, status: 'ok', payload, hash }])]);
    res.json(payload);
  });

  router.post('/runs', express.json(), async (req, res) => {
    await db.query(
      `UPDATE "SyncRuns" SET status = 'interrupted', "finishedAt" = now()
       WHERE source = $1 AND status = 'running'`, [req.body?.source]);
    res.json(await db.queryOne('INSERT INTO "SyncRuns" (source, quick) VALUES ($1, $2) RETURNING id', [req.body?.source, req.body?.quick === true]));
  });

  router.patch('/runs/:id', express.json(), async (req, res) => {
    const { status = null, phase = null, stats = null, message = null } = req.body ?? {};
    if (status && !FINISHED.includes(status)) throw badRequest('unknown status');
    const run = await db.queryOne(
      `UPDATE "SyncRuns" SET status = COALESCE($2, status), phase = COALESCE($3, phase),
         stats = COALESCE($4::jsonb, stats), message = COALESCE($5, message), "updatedAt" = now(),
         "finishedAt" = CASE WHEN $2::text IS NULL THEN "finishedAt" ELSE now() END
       WHERE id = $1 RETURNING source, "stopRequested", quick`,
      [req.params.id, status, phase, stats && JSON.stringify(stats), message]);
    if (!run) return res.status(404).json({ error: 'Unknown run' });
    // An expired session is still tried at the normal interval: a network
    // problem can look the same. Other failures are retried after an hour.
    if (run.quick) {
      // A quick run leaves the full ones as planned, unless Garmin asks for a break.
      await db.query(
        `UPDATE "Crawlers" c SET "lastSeenAt" = now(),
           connection = CASE WHEN $2::text = 'auth_required' THEN 'expired' ELSE c.connection END,
           "nextRunAt" = CASE WHEN $2::text = 'rate_limited' THEN GREATEST(c."nextRunAt", now() + interval '1 hour') ELSE c."nextRunAt" END,
           "nextQuickAt" = CASE WHEN $2::text IN ('failed', 'rate_limited') THEN now() + interval '1 hour' ELSE c."nextQuickAt" END
         WHERE source = $1`, [run.source, status]);
      if (status) await db.query(`DELETE FROM "SyncRuns" WHERE source = $1 AND quick AND "startedAt" < now() - interval '2 days'`, [run.source]);
      if (status === 'completed') checkCoach().catch((e) => console.error('The coach failed:', e.message));
      return res.json({ stopRequested: run.stopRequested, chores: false });
    }
    await db.query(
      `UPDATE "Crawlers" c SET "lastSeenAt" = now(),
         connection = CASE WHEN $2::text = 'auth_required' THEN 'expired'
                           WHEN $2::text = 'completed' THEN 'connected' ELSE c.connection END,
         "nextQuickAt" = CASE WHEN $2::text IN ('failed', 'rate_limited') THEN now() + interval '1 hour' ELSE c."nextQuickAt" END,
         "nextRunAt" = CASE WHEN $2::text IS NULL THEN c."nextRunAt"
                            WHEN $2::text IN ('failed', 'rate_limited') THEN now() + interval '1 hour'
                            WHEN $2::text = 'completed' THEN GREATEST(now() + interval '1 minute',
                              (SELECT "startedAt" FROM "SyncRuns" WHERE id = $3)
                                + (c.config->>'intervalHours')::int * interval '1 hour')
                            ELSE now() + (c.config->>'intervalHours')::int * interval '1 hour' END
       WHERE source = $1`, [run.source, status, req.params.id]);
    if (status === 'completed') checkCoach().catch((e) => console.error('The coach failed:', e.message));
    // a workout for the Garmin calendar should not wait for a sync of hours
    res.json({ stopRequested: run.stopRequested, chores: run.source === 'garmin' && !status && await choreWaiting() });
  });

  return router;
}
