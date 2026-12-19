// Read side for the GUI: readable lists, and the raw record behind any of them.
import { Router } from 'express';
import * as db from '../db/connection.js';
import { decoupling, matchPlan } from '../planning.js';

const FILES_DIR = process.env.FILES_DIR || '/data/files';
const page = (q) => [Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200), Math.max(parseInt(q.offset, 10) || 0, 0)];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (day, n) => new Date(Date.parse(day) + n * 86400e3).toISOString().slice(0, 10);
// A day in the athlete's time zone, whatever the server's clock is set to.
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: process.env.TZ || 'Europe/Amsterdam' });

// One planned workout, from an entry of Garmin's calendar.
const PLANNED = (entry) => `
  ${entry}->>'workoutScheduleId' AS id, ${entry}#>>'{workout,workoutId}' AS "workoutId",
  ${entry}->>'calendarDate' AS day, ${entry}#>>'{workout,workoutName}' AS name,
  ${entry}#>>'{workout,sportType,sportTypeKey}' AS sport,
  json_number(${entry}, 'workout', 'estimatedDurationInSecs')::float AS seconds`;
// A run is easy when at least this share of its heart rate time is below zone 3.
const EASY_SHARE = 0.75;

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

  // Planned and done, matched, for a range of days.
  router.get('/planning', async (req, res) => {
    const { from, to } = req.query;
    if (!DAY.test(from) || !DAY.test(to) || !(Date.parse(to) - Date.parse(from) <= 400 * 86400e3)) {
      return res.status(400).json({ error: 'from and to must be days, at most 400 apart' });
    }
    // Look further on both sides: a workout can be done before or after its planned day.
    const range = [addDays(from, -21), addDays(to, 21)];
    const [calendar, remembered, activities, limits] = await Promise.all([
      db.query(`SELECT DISTINCT ON (e->>'workoutScheduleId') ${PLANNED('e')}
                FROM "RawRecords" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload) = 'array' THEN r.payload ELSE '[]' END) e
                WHERE r.source = 'garmin' AND r.kind = 'scheduled_workouts' AND r.status = 'ok' AND e->>'calendarDate' BETWEEN $1 AND $2
                ORDER BY e->>'workoutScheduleId', r."fetchedAt" DESC`, range),
      db.query(`SELECT ${PLANNED('r.payload')} FROM "RawRecords" r
                WHERE r.source = 'garmin' AND r.kind = 'planned_workout' AND r.status = 'ok' AND r.day BETWEEN $1 AND $2`, range),
      db.query(`SELECT a.source, a.id, a.day::text AS day, a."startTime", a.name, a.type, a."durationSeconds"::float AS seconds,
                       a."distanceKm"::float AS km, a."averageHeartRate"::float AS "heartRate", a."trainingLoad"::float AS load,
                       r.payload->>'workoutId' AS "workoutId",
                       CASE WHEN w.key IS NOT NULL THEN jsonb_build_object('name', w.payload#>>'{0,workoutName}', 'steps', w.payload#>'{0,steps}') END AS workout
                FROM "Activities" a
                JOIN "RawRecords" r ON r.source = a.source AND r.kind = 'activity' AND r.key = a.id
                LEFT JOIN "RawRecords" w ON w.source = a.source AND w.kind = 'activity_workouts' AND w.key = a.id AND w.status = 'ok'
                WHERE a.day BETWEEN $1 AND $2 ORDER BY a."startTime"`, range),
      db.queryOne(`SELECT (SELECT min(day)::text FROM "Activities") AS "syncedFrom",
                          (SELECT min(e->>'calendarDate') FROM "RawRecords" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload) = 'array' THEN r.payload ELSE '[]' END) e
                           WHERE r.source = 'garmin' AND r.kind = 'scheduled_workouts' AND r.status = 'ok') AS "calendarFrom"`),
    ]);
    const entries = matchPlan({ calendar: calendar.rows, remembered: remembered.rows, activities: activities.rows,
      today: today(), syncedFrom: limits.syncedFrom });
    res.json({ ...limits, today: today(), from, to, entries: entries.filter((e) => e.day >= from && e.day <= to) });
  });

  // A year of runs and resting heart rate, for the charts.
  router.get('/trends', async (_req, res) => {
    const since = addDays(today(), -365);
    const [runs, resting, limits] = await Promise.all([
      db.query(`SELECT a.source, a.id, a.day::text AS day, a.name, a."distanceKm"::float AS km, a."durationSeconds"::float AS seconds,
                       a."averageHeartRate"::float AS "heartRate",
                       json_number(r.payload, 'averageRunningCadenceInStepsPerMinute')::float AS cadence,
                       json_number(r.payload, 'avgGroundContactTime')::float AS "groundContact",
                       -- corrected for hills when Garmin has it
                       (60 * COALESCE(json_number(d.payload, 'summaryDTO', 'avgGradeAdjustedSpeed'), json_number(r.payload, 'averageSpeed'))
                        / NULLIF(a."averageHeartRate", 0))::float AS efficiency,
                       COALESCE((z.easy / NULLIF(z.total, 0)) >= ${EASY_SHARE}, false) AS easy
                FROM "Activities" a
                JOIN "RawRecords" r ON r.source = a.source AND r.kind = 'activity' AND r.key = a.id
                LEFT JOIN "RawRecords" d ON d.source = a.source AND d.kind = 'activity_detail' AND d.key = a.id AND d.status = 'ok'
                CROSS JOIN LATERAL (SELECT sum(s) FILTER (WHERE n <= 2) AS easy, sum(s) AS total FROM
                  (SELECT n, json_number(r.payload, 'hrTimeInZone_' || n) AS s FROM generate_series(1, 5) n) q) z
                WHERE a.day >= $1 AND a.type LIKE '%running%' AND a."distanceKm" > 0 ORDER BY a."startTime"`, [since]),
      db.query(`SELECT day::text AS day, json_number(payload, 'restingHeartRate')::float AS value FROM "RawRecords"
                WHERE source = 'garmin' AND kind = 'daily_summary' AND status = 'ok' AND day >= $1
                  AND json_number(payload, 'restingHeartRate') IS NOT NULL ORDER BY day`, [since]),
      db.queryOne('SELECT min(day)::text AS "syncedFrom" FROM "Activities"'),
    ]);
    // The latest long, easy and steady run.
    let long, drift = null;
    for (long of runs.rows.filter((r) => r.easy && r.seconds >= 45 * 60).slice(-8).reverse()) {
      const series = await db.queryOne(
        `SELECT payload FROM "RawRecords" WHERE source = $1 AND kind = 'activity_series' AND key = $2 AND status = 'ok'`, [long.source, long.id]);
      drift = series && decoupling(series.payload);
      if (drift != null) break;
    }
    res.json({ ...limits, today: today(), runs: runs.rows, restingHeartRate: resting.rows,
      decoupling: drift == null ? null : { value: drift, day: long.day, km: long.km } });
  });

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
