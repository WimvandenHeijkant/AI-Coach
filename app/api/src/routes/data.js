// Read side for the GUI: readable lists, and the raw record behind any of them.
import { Router } from 'express';
import * as db from '../db/connection.js';
import { loadPlan, loadTrends } from '../training.js';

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
    res.json({ rows: rows.rows, total: total.n, types: types.rows });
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

  router.get('/trends', async (_req, res) => res.json(await loadTrends()));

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
