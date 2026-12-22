// Read side for the GUI: readable lists, and the raw record behind any of them.
import express, { Router } from 'express';
import { loadActivity } from '../activity.js';
import { weighIns } from '../body.js';
import * as db from '../db/connection.js';
import { classify, setLabel } from '../classify.js';
import { loadHome, loadNight } from '../home.js';
import { loadPeriod, recoveryPeriod, runningPeriod } from '../load.js';
import { changePlan } from '../planChanges.js';
import { moveBack } from '../garminMoves.js';
import { listRoutes, plannedRoute, removeRoute, roadsOf, sendRoute } from '../maps/store.js';
import { routingOn } from '../maps/brouter.js';
import { loadPlan, today } from '../training.js';

const FILES_DIR = process.env.FILES_DIR || '/data/files';
const page = (q) => [Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200), Math.max(parseInt(q.offset, 10) || 0, 0)];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// The days asked for, or an error for the caller.
function period({ from, to }) {
  if (!DAY.test(from) || !DAY.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || from > to) {
    throw Object.assign(new Error('from and to must be days, in that order'), { status: 400 });
  }
  return [from, to];
}
export function dataRouter() {
  const router = Router();

  router.get('/activities', async (req, res) => {
    const where = `($1 = '' OR name ILIKE '%' || $1 || '%') AND ($2 = '' OR type = $2) AND day BETWEEN $3 AND $4`;
    const days = period(req.query), filter = [String(req.query.search ?? ''), String(req.query.type ?? ''), ...days];
    const [rows, total, types] = await Promise.all([
      db.query(`SELECT *, day::text AS day FROM "Activities" WHERE ${where}
                ORDER BY "startTime" DESC NULLS LAST, id LIMIT $5 OFFSET $6`, [...filter, ...page(req.query)]),
      db.queryOne(`SELECT count(*)::int AS n, sum("durationSeconds")::float AS seconds, sum("distanceKm")::float AS km, sum("elevationGain")::float AS climb,
                     sum("trainingLoad")::float AS load, (SELECT min(day)::text FROM "Activities") AS "firstDay" FROM "Activities" WHERE ${where}`, filter),
      db.query('SELECT type, count(*)::int AS n FROM "Activities" WHERE type IS NOT NULL AND day BETWEEN $1 AND $2 GROUP BY type ORDER BY n DESC', days),
    ]);
    const withLabel = (r) => ({ ...r, countsAs: classify({ ...r, seconds: r.durationSeconds, heartRate: r.averageHeartRate, load: r.trainingLoad }) });
    const { n, firstDay, ...sums } = total;
    res.json({ from: days[0] < '1000' ? firstDay : days[0], to: days[1], firstDay, rows: rows.rows.map(withLabel), total: n, sums, types: types.rows });
  });

  // Training or movement. Automatic goes back to the proposal.
  router.put('/activities/:source/:id/counts-as', express.json({ limit: '1kb' }), async (req, res) => {
    const as = req.body?.as;
    if (!['training', 'movement', 'automatic'].includes(as)) return res.status(400).json({ error: 'as must be training, movement or automatic' });
    const known = await setLabel(req.params.source, [req.params.id], as === 'automatic' ? null : as, 'You');
    if (!known.length) return res.status(404).json({ error: 'No such activity' });
    res.json({ ok: true });
  });

  // Averages per day, week or month, and over the whole period.
  router.get('/daily', async (req, res) => {
    const [asked, to] = period(req.query);
    const per = ['day', 'week', 'month'].includes(req.query.per) ? req.query.per : 'day';
    const first = (await db.queryOne(`SELECT min(day)::text AS day FROM "RawRecords" WHERE source = 'garmin' AND kind = 'daily_summary' AND status = 'ok'`)).day;
    const from = asked < '1000' ? first ?? to : asked;
    const values = ['sleepSeconds', 'sleepScore', 'hrv', 'restingHeartRate', 'bodyBatteryLow', 'bodyBatteryHigh', 'stress', 'steps', 'moderateMinutes', 'vigorousMinutes']
      .map((c) => `avg(v."${c}")::float AS "${c}"`).join(', ');
    const source = 'FROM "DailyValues" v WHERE v.day BETWEEN $1 AND $2';
    const [rows, average] = await Promise.all([
      db.query(`SELECT v.source, date_trunc($3, v.day::timestamp)::date::text AS day, count(*)::int AS days, ${values} ${source} GROUP BY 1, 2 ORDER BY 2 DESC`, [from, to, per]),
      db.queryOne(`SELECT count(*)::int AS days, ${values} ${source}`, [from, to]),
    ]);
    res.json({ from, to, per, firstDay: first, rows: rows.rows, average });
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
    if (action === 'move-back') return res.json(await moveBack(id, 'You', today()));
    if (!['undo', 'remove'].includes(action)) return res.status(404).json({ error: 'Not found' });
    res.json(await changePlan({ action, plannedId: id }, 'You', today()));
  });

  router.get('/trends', async (req, res) => res.json(await runningPeriod(...period(req.query))));
  router.get('/weight', async (_req, res) => res.json({ today: today(), weighIns: await weighIns('0001-01-01', '9999-12-31') }));
  router.get('/load', async (req, res) => res.json(await loadPeriod(...period(req.query))));
  router.get('/recovery', async (req, res) => res.json(await recoveryPeriod(...period(req.query))));

  router.get('/home', async (_req, res) => res.json(await loadHome()));
  router.get('/night/:day', async (req, res) => {
    const [day] = period({ from: req.params.day, to: req.params.day });
    res.json({ night: await loadNight(day) });
  });

  // Routes: what the roads of an activity were like, and routes an assistant made. Pressing a button here is the user's own yes.
  router.get('/activity/:source/:id/roads', async (req, res) => res.json(await roadsOf(req.params.source, req.params.id) ?? { status: 'off' }));
  router.get('/routes', async (_req, res) => res.json({ on: routingOn(), routes: await listRoutes() }));
  const routeId = (req) => { const id = Number(req.params.id); if (!Number.isSafeInteger(id) || id <= 0) throw Object.assign(new Error('Not found'), { status: 404, explain: true }); return id; };
  router.get('/routes/:id', async (req, res) => {
    const r = await plannedRoute(routeId(req), { withLine: true });
    if (!r) return res.status(404).json({ error: 'Not found' });
    res.json(r);
  });
  router.post('/routes/:id/garmin', async (req, res) => res.json(await sendRoute(routeId(req))));
  router.post('/routes/:id/remove', async (req, res) => res.json(await removeRoute(routeId(req))));

  // Everything stored under one key: an activity id or a day.
  router.get('/activity/:source/:id', async (req, res) => {
    const found = await loadActivity(req.params.source, req.params.id);
    if (!found) return res.status(404).json({ error: 'No such activity' });
    res.json(found);
  });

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
