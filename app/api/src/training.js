// Training data for the GUI and the MCP server.
import * as db from './db/connection.js';
import { MOST_DAYS, planChangesBetween } from './planChanges.js';
import { pendingWorkouts } from './coachWorkouts.js';
import { movesOf } from './garminMoves.js';
import { garminPlanFrom, historyPlan, trainingPeaksBetween, withTrainingPeaks } from './trainingPeaks.js';
import { decoupling, matchPlan } from './planning.js';

export const addDays = (day, n) => new Date(Date.parse(day) + n * 86400e3).toISOString().slice(0, 10);
// A day in the athlete's time zone, whatever the server's clock is set to.
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: process.env.TZ || 'Europe/Amsterdam' });

// One planned workout, from an entry of Garmin's calendar.
const PLANNED = (entry) => `
  ${entry}->>'workoutScheduleId' AS id, ${entry}#>>'{workout,workoutId}' AS "workoutId",
  ${entry}->>'calendarDate' AS day, ${entry}#>>'{workout,workoutName}' AS name,
  ${entry}#>>'{workout,sportType,sportTypeKey}' AS sport,
  json_number(${entry}, 'workout', 'estimatedDurationInSecs')::float AS seconds`;
// A run is easy when at least this share of its heart rate time is below zone 3.
const EASY_SHARE = 0.75;

// Planned and done, matched, for a range of days.
export async function loadPlan(from, to) {
  // Look further on both sides: a workout can be done before or after its planned day.
  const range = [addDays(from, -MOST_DAYS), addDays(to, MOST_DAYS)];
  const [calendar, remembered, activities, limits, own, peaks, planFrom] = await Promise.all([
    db.query(`SELECT DISTINCT ON (e->>'workoutScheduleId') ${PLANNED('e')}
              FROM "RawRecords" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload) = 'array' THEN r.payload ELSE '[]' END) e
              WHERE r.source = 'garmin' AND r.kind = 'scheduled_workouts' AND r.status = 'ok' AND e->>'calendarDate' BETWEEN $1 AND $2
              ORDER BY e->>'workoutScheduleId', r."fetchedAt" DESC`, range),
    db.query(`SELECT ${PLANNED('r.payload')} FROM "RawRecords" r
              WHERE r.source = 'garmin' AND r.kind = 'planned_workout' AND r.status = 'ok' AND r.day BETWEEN $1 AND $2`, range),
    db.query(`SELECT a.source, a.id, a.day::text AS day, a."startTime", a.name, a.type, a."durationSeconds"::float AS seconds,
                     a."distanceKm"::float AS km, a."averageHeartRate"::float AS "heartRate", a."trainingLoad"::float AS load,
                     a."workoutId", a."aboveZone1Seconds"::float, a.label, a."labelBy",
                     CASE WHEN w.key IS NOT NULL THEN jsonb_build_object('name', w.payload#>>'{0,workoutName}', 'steps', w.payload#>'{0,steps}') END AS workout,
                     -- the laps of a workout, with the planned step each belongs to
                     CASE WHEN w.key IS NOT NULL THEN (SELECT jsonb_agg(jsonb_build_object('step', l->'wktStepIndex', 'seconds', l->'duration', 'metres', l->'distance', 'heartRate', l->'averageHR', 'speed', l->'averageSpeed',
                         'power', json_number(l, 'averagePower') * (1 + COALESCE(p.percent, 0) / 100)) ORDER BY json_number(l, 'lapIndex'))
                       FROM "RawRecords" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t.payload->'lapDTOs') = 'array' THEN t.payload->'lapDTOs' ELSE '[]' END) l
                       WHERE t.source = a.source AND t.kind = 'activity_splits' AND t.key = a.id AND t.status = 'ok') END AS laps
              FROM "Activities" a
              LEFT JOIN "RawRecords" w ON w.source = a.source AND w.kind = 'activity_workouts' AND w.key = a.id AND w.status = 'ok'
              LEFT JOIN "PowerMeters" p ON w.key IS NOT NULL AND a."averagePower" IS NOT NULL AND p.serial = power_meter(a.source, a.id)
              WHERE a.day BETWEEN $1 AND $2 ORDER BY a."startTime"`, range),
    db.queryOne(`SELECT (SELECT min(day)::text FROM "Activities") AS "syncedFrom",
                        (SELECT min(e->>'calendarDate') FROM "RawRecords" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload) = 'array' THEN r.payload ELSE '[]' END) e
                         WHERE r.source = 'garmin' AND r.kind = 'scheduled_workouts' AND r.status = 'ok') AS "calendarFrom"`),
    planChangesBetween(range),
    trainingPeaksBetween(...range),
    garminPlanFrom(),
  ]);
  const coach = await pendingWorkouts(range, [...calendar.rows, ...remembered.rows]);
  const entries = matchPlan({ calendar: calendar.rows, remembered: remembered.rows, activities: activities.rows, ...own, items: [...own.items, ...coach], history: historyPlan(peaks, planFrom),
    today: today(), syncedFrom: limits.syncedFrom });
  const shown = entries.filter((e) => e.day >= from && e.day <= to);
  // moved in Garmin from here: also after Garmin's calendar has the new day
  const moves = await movesOf([...new Set(shown.map((e) => e.plannedId).filter((id) => /^\d+$/.test(id ?? '')))]);
  const { entries: plan, onlyInTrainingPeaks } = withTrainingPeaks(shown.map((e) => (moves.has(e.plannedId) ? { ...e, garminMove: moves.get(e.plannedId) } : e)),
    peaks.filter((t) => t.day >= from && t.day <= to));
  return { ...limits, today: today(), from, to, entries: plan, onlyInTrainingPeaks };
}

// Runs with what shows form and fitness.
export const loadRuns = async (from, to) => (await db.query(`SELECT a.source, a.id, a.day::text AS day, a.name, a."distanceKm"::float AS km, a."durationSeconds"::float AS seconds,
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
              WHERE a.day BETWEEN $1 AND $2 AND a.type LIKE '%running%' AND a."distanceKm" > 0 ORDER BY a."startTime"`, [from, to])).rows;

export async function loadTrends(from = addDays(today(), -365), to = today()) {
  const [runs, limits] = await Promise.all([loadRuns(from, to), db.queryOne('SELECT min(day)::text AS "syncedFrom" FROM "Activities"')]);
  // The latest long, easy and steady run.
  let long, drift = null;
  for (long of runs.filter((r) => r.easy && r.seconds >= 45 * 60).slice(-8).reverse()) {
    const series = await db.queryOne(
      `SELECT payload FROM "RawRecords" WHERE source = $1 AND kind = 'activity_series' AND key = $2 AND status = 'ok'`, [long.source, long.id]);
    drift = series && decoupling(series.payload);
    if (drift != null) break;
  }
  return { ...limits, today: today(), runs,
    decoupling: drift == null ? null : { value: drift, day: long.day, km: long.km } };
}
