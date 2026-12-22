// What a crawler worker uses to announce itself and to get its orders.
import express, { Router } from 'express';
import * as db from '../db/connection.js';
import { choreDone, nextChore } from '../coachWorkouts.js';
import { moveDone, nextMove } from '../garminMoves.js';
import { courseDone, mapTiles, nextCourse } from '../maps/store.js';
import { appTaken, clearLogin, setLoginState, takeApp, takeCode, takeCredentials } from '../crawlers/logins.js';

export function workerRouter() {
  const router = Router();
  router.use(express.json());

  router.post('/register', async (req, res) => {
    const { source, manifest } = req.body;
    await db.tx(async (c) => {
      await c.query(`INSERT INTO "Sources" (id, name) VALUES ($1, $2)
                     ON CONFLICT (id) DO UPDATE SET name = excluded.name`, [source, manifest.displayName]);
      await c.query(`INSERT INTO "Crawlers" (source, manifest, "lastSeenAt") VALUES ($1, $2, now())
                     ON CONFLICT (source) DO UPDATE SET manifest = excluded.manifest, "lastSeenAt" = now(),
                       "nextRunAt" = COALESCE("Crawlers"."nextRunAt", now())`, [source, JSON.stringify(manifest)]);
      // A worker that just started is not running anything.
      await c.query(`UPDATE "SyncRuns" SET status = 'interrupted', "finishedAt" = now()
                     WHERE source = $1 AND status = 'running'`, [source]);
    });
    appTaken(source);
    res.json({ ok: true });
  });

  // Asked every few seconds while idle. Returns at most one command.
  router.post('/poll', async (req, res) => {
    const { source } = req.body;
    const app = takeApp(source);
    if (app) return res.json({ command: 'configure', ...app });
    const login = takeCredentials(source);
    if (login) return res.json({ command: 'login', ...login });
    await db.query('UPDATE "Crawlers" SET "lastSeenAt" = now() WHERE source = $1', [source]);
    if (source === 'garmin') {
      const chore = await nextChore() ?? await nextMove() ?? await nextCourse();
      if (chore) return res.json(chore);
    }
    const due = await db.queryOne(
      `UPDATE "Crawlers" SET "runRequested" = false, "nextRunAt" = NULL
       WHERE source = $1 AND connection <> 'disconnected'
         AND ("runRequested" OR ((config->>'scheduled')::boolean AND "nextRunAt" <= now()))
       RETURNING config`, [source]);
    if (due) return res.json({ command: 'run', config: due.config });
    // Between the full runs: a quick one, when asked for or every so many minutes.
    const quick = await db.queryOne(
      `UPDATE "Crawlers" SET "quickRequested" = false,
         "nextQuickAt" = now() + make_interval(mins => GREATEST(COALESCE((config->>'quickMinutes')::int, (manifest->'quick'->>'defaultMinutes')::int, 0), 5))
       WHERE source = $1 AND connection = 'connected' AND manifest ? 'quick'
         AND ("quickRequested" OR ((config->>'scheduled')::boolean AND COALESCE((config->>'quickMinutes')::int, (manifest->'quick'->>'defaultMinutes')::int, 0) > 0
              AND COALESCE("nextQuickAt", now()) <= now()))
       RETURNING config`, [source]);
    if (quick) return res.json({ command: 'run', quick: true, config: quick.config });
    const row = await db.queryOne('SELECT connection FROM "Crawlers" WHERE source = $1', [source]);
    res.json({ command: row?.connection === 'disconnected' ? 'forget' : null });
  });

  router.post('/login', async (req, res) => {
    const { source, state, message = null, accountName = null } = req.body;
    setLoginState(source, state, message);
    if (state === 'connected') {
      await db.query(`UPDATE "Crawlers" SET connection = 'connected', "accountName" = $2, "nextRunAt" = now()
                      WHERE source = $1`, [source, accountName]);
      clearLogin(source);
    }
    res.json({ ok: true });
  });

  // Also asked during a sync, when the answer to a progress report says there is something to do.
  router.post('/chore', async (req, res) => res.json(req.body?.source === 'garmin' && (await nextChore() ?? await nextMove() ?? await nextCourse()) || { command: null }));
  router.post('/chore/:id', async (req, res) => {
    const { ok, workoutId, scheduleId, problem } = req.body ?? {};
    const move = /^move-(\d{1,15})$/.exec(req.params.id)?.[1];
    const course = /^route-(\d{1,15})$/.exec(req.params.id)?.[1];
    if (move) await moveDone(Number(move), { ok: ok === true, problem });
    else if (course) await courseDone(Number(course), { ok: ok === true, courseId: req.body?.courseId ?? null, problem });
    else if (/^\d{1,15}$/.test(req.params.id)) await choreDone(Number(req.params.id), { ok: ok === true, workoutId, scheduleId, problem });
    res.json({ ok: true });
  });

  // For the maps service: which map tiles the route planner needs.
  router.get('/map-tiles', async (_req, res) => res.json({ tiles: await mapTiles() }));

  router.get('/login-code', (req, res) => res.json(takeCode(req.query.source)));

  return router;
}
