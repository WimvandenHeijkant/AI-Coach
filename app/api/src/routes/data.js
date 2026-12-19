// Read side for the GUI: readable lists, and the raw record behind any of them.
import express, { Router } from 'express';
import { weighIns } from '../body.js';
import * as db from '../db/connection.js';
import { classify, setLabel } from '../classify.js';
import { loadAndRecovery } from '../load.js';
import { changePlan } from '../planChanges.js';
import { loadPlan, loadTrends, today } from '../training.js';

const FILES_DIR = process.env.FILES_DIR || '/data/files';
const page = (q) => [Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200), Math.max(parseInt(q.offset, 10) || 0, 0)];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function dataRouter() {
  const router = Router();

  router.get('/activities', async (req, res) => {
    const where = `($1 = '' OR name ILIKE '%' || $1 || '%') AND ($2 = '' OR type = $2)`;
    const filter = [String(req.query.search ?? ''), String(req.query.type ?? '')];
    const [rows, total, types] = await Promise.all([
      db.query(`SELECT *, day::text AS day FROM "Activities" WHERE ${where}
                ORDER BY "startTime" DESC NULLS LAST, id LIMIT $3 OFFSET $4`, [...filter, ...page(req.query)]),
      db.queryOne(`SELECT count(*)::int AS n FROM "Activities" WHERE ${where}`, filter),
      db.query('SELECT type, count(*)::int AS n FROM "Activities" WHERE type IS NOT NULL GROUP BY type ORDER BY n DESC'),
    ]);
    const withLabel = (r) => ({ ...r, countsAs: classify({ ...r, seconds: r.durationSeconds, heartRate: r.averageHeartRate, load: r.trainingLoad }) });
    res.json({ rows: rows.rows.map(withLabel), total: total.n, types: types.rows });
  });

  // Training or movement. Automatic goes back to the proposal.
  router.put('/activities/:source/:id/counts-as', express.json({ limit: '1kb' }), async (req, res) => {
    const as = req.body?.as;
    if (!['training', 'movement', 'automatic'].includes(as)) return res.status(400).json({ error: 'as must be training, movement or automatic' });
    const known = await setLabel(req.params.source, [req.params.id], as === 'automatic' ? null : as, 'You');
    if (!known.length) return res.status(404).json({ error: 'No such activity' });
    res.json({ ok: true });
  });

  router.get('/daily', async (req, res) => {
    const [rows, total] = await Promise.all([
      db.query(`SELECT *, day::text AS day FROM "DailyValues" ORDER BY "DailyValues".day DESC LIMIT $1 OFFSET $2`, page(req.query)),
      db.queryOne(`SELECT count(*)::int AS n FROM "RawRecords"
                   WHERE source = 'garmin' AND kind = 'daily_summary' AND status = 'ok'`),
    ]);
    res.json({ rows: rows.rows, total: total.n });
  });

  router.get('/planning', async (req, res) => {
    const { from, to } = req.query;
    if (!DAY.test(from) || !DAY.test(to) || !(Date.parse(to) - Date.parse(from) <= 400 * 86400e3)) {
      return res.status(400).json({ error: 'from and to must be days, at most 400 apart' });
    }
    res.json(await loadPlan(from, to));
  });

  // Back to the plan as it was, or away with something that was added here.
  router.post('/plan/:id/:action', async (req, res) => {
    const { id, action } = req.params;
    if (!['undo', 'remove'].includes(action)) return res.status(404).json({ error: 'Not found' });
    res.json(await changePlan({ action, plannedId: id }, 'You', today()));
  });

  router.get('/trends', async (_req, res) => res.json(await loadTrends()));
  router.get('/weight', async (_req, res) => res.json({ today: today(), weighIns: await weighIns('0001-01-01', '9999-12-31') }));
  router.get('/load', async (_req, res) => res.json(await loadAndRecovery()));

  // Everything stored under one key: an activity id or a day.
  router.get('/records/:source/:key', async (req, res) => {
    const { rows } = await db.query(
      `SELECT kind, status, payload, "fetchedAt" FROM "RawRecords"
       WHERE source = $1 AND key = $2 AND status = 'ok' ORDER BY kind`, [req.params.source, req.params.key]);
    res.json(rows);
  });

  router.get('/files/:source/:key', async (req, res) => {
    const row = await db.queryOne(
      `SELECT payload->>'path' AS path FROM "RawRecords"
       WHERE source = $1 AND kind = 'activity_file' AND key = $2 AND status = 'ok'`, [req.params.source, req.params.key]);
    if (!row) return res.status(404).json({ error: 'No file' });
    res.download(row.path, { root: FILES_DIR });
  });

  return router;
}
