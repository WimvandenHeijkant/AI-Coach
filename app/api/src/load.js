// Training load and recovery, for the GUI and the MCP server.
import * as db from './db/connection.js';
import { classify } from './classify.js';
import { sportGroup } from './sports.js';
import { addDays, today } from './training.js';

// Garmin numbers its messages: MAINTAINING_2 is one of several texts about MAINTAINING.
const word = (phrase) => phrase?.replace(/_\d+$/, '').toLowerCase() ?? null;

// Per day: the load of the last 7 days (acute), the long-term load (chronic) and the range Garmin calls optimal for the acute load.
export async function loadBalance(from, to) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (d->>'calendarDate') d->>'calendarDate' AS day,
            json_number(d, 'acuteTrainingLoadDTO', 'dailyTrainingLoadAcute')::float AS acute,
            json_number(d, 'acuteTrainingLoadDTO', 'dailyTrainingLoadChronic')::float AS chronic,
            json_number(d, 'acuteTrainingLoadDTO', 'minTrainingLoadChronic')::float AS "optimalLow",
            json_number(d, 'acuteTrainingLoadDTO', 'maxTrainingLoadChronic')::float AS "optimalHigh",
            json_number(d, 'acuteTrainingLoadDTO', 'dailyAcuteChronicWorkloadRatio')::float AS ratio,
            d#>>'{acuteTrainingLoadDTO,acwrStatus}' AS "loadStatus", d->>'trainingStatusFeedbackPhrase' AS "trainingStatus"
     FROM "RawRecords" r
     CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(r.payload->'reportData') = 'object' THEN r.payload->'reportData' ELSE '{}' END) device
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(device.value) = 'array' THEN device.value ELSE '[]' END) d
     WHERE r.source = 'garmin' AND r.kind = 'training_load' AND r.status = 'ok' AND r.day BETWEEN $1::date - 27 AND $2
       AND d->>'calendarDate' BETWEEN $1::text AND $2::text AND json_number(d, 'acuteTrainingLoadDTO', 'dailyTrainingLoadAcute') IS NOT NULL
     -- with more than one watch, the one Garmin trains by
     ORDER BY d->>'calendarDate', (d->>'primaryTrainingDevice' = 'true') DESC NULLS LAST, r."fetchedAt" DESC`, [from, to]);
  return rows.map((r) => ({ ...r, loadStatus: word(r.loadStatus), trainingStatus: word(r.trainingStatus) }));
}

// The load of the last 4 weeks by kind of effort, each with Garmin's target. Null when Garmin has none.
export async function loadFocus() {
  const row = await db.queryOne(
    `SELECT b.value AS focus FROM "RawRecords" r
     CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(r.payload#>'{mostRecentTrainingLoadBalance,metricsTrainingLoadBalanceDTOMap}') = 'object'
       THEN r.payload#>'{mostRecentTrainingLoadBalance,metricsTrainingLoadBalanceDTOMap}' ELSE '{}' END) b
     WHERE r.source = 'garmin' AND r.kind = 'training_status' AND r.status = 'ok'
     ORDER BY r.day DESC, (b.value->>'primaryTrainingDevice' = 'true') DESC NULLS LAST LIMIT 1`);
  return row ? focusParts(row.focus) : null;
}

export function focusParts(f) {
  const part = (id, name) => {
    const [load, low, high] = [f[name], f[`${name}TargetMin`], f[`${name}TargetMax`]];
    const status = load == null || low == null || high == null ? null : load < low ? 'below' : load > high ? 'above' : 'within';
    return { id, load: load ?? null, targetLow: low ?? null, targetHigh: high ?? null, status };
  };
  return { day: f.calendarDate, feedback: word(f.trainingBalanceFeedbackPhrase),
    parts: [part('anaerobic', 'monthlyLoadAnaerobic'), part('highAerobic', 'monthlyLoadAerobicHigh'), part('lowAerobic', 'monthlyLoadAerobicLow')] };
}

// Sleep and heart rate variability per night, under the day you woke up.
export async function loadNights(from, to) {
  const { rows } = await db.query(
    `SELECT COALESCE(s.key, h.key) AS day,
            json_number(s.payload, 'dailySleepDTO', 'sleepScores', 'overall', 'value')::float AS "sleepScore",
            json_number(s.payload, 'dailySleepDTO', 'sleepTimeSeconds')::float AS "sleepSeconds",
            json_number(h.payload, 'hrvSummary', 'lastNightAvg')::float AS hrv,
            json_number(h.payload, 'hrvSummary', 'weeklyAvg')::float AS "hrvWeek",
            json_number(h.payload, 'hrvSummary', 'baseline', 'balancedLow')::float AS "hrvLow",
            json_number(h.payload, 'hrvSummary', 'baseline', 'balancedUpper')::float AS "hrvHigh",
            h.payload#>>'{hrvSummary,status}' AS "hrvStatus"
     FROM (SELECT key, payload FROM "RawRecords" WHERE source = 'garmin' AND kind = 'sleep' AND status = 'ok' AND day BETWEEN $1 AND $2) s
     FULL JOIN (SELECT key, payload FROM "RawRecords" WHERE source = 'garmin' AND kind = 'hrv' AND status = 'ok' AND day BETWEEN $1 AND $2) h ON h.key = s.key
     ORDER BY 1`, [from, to]);
  return rows.map((r) => ({ ...r, hrvStatus: word(r.hrvStatus) }));
}

// Exercise load per activity, with whether it was training.
export async function exerciseLoad(from, to) {
  const { rows } = await db.query(
    `SELECT day::text AS day, name, type, "durationSeconds"::float AS seconds, "averageHeartRate"::float AS "heartRate", "trainingLoad"::float AS load,
            "workoutId", "aboveZone1Seconds"::float, label, "labelBy"
     FROM "Activities" WHERE day BETWEEN $1 AND $2 ORDER BY "startTime"`, [from, to]);
  return rows.map((a) => ({ day: a.day, name: a.name, sport: sportGroup(a.type), load: a.load ?? 0, as: classify(a).as }));
}

// A year, for the dashboard.
export async function loadAndRecovery() {
  const now = today(), since = addDays(now, -366);
  const [balance, focus, nights, exercise, limits] = await Promise.all([loadBalance(since, now), loadFocus(), loadNights(addDays(now, -27), now),
    exerciseLoad(since, now), db.queryOne('SELECT min(day)::text AS "syncedFrom" FROM "Activities"')]);
  return { ...limits, today: now, balance, focus, nights, exercise };
}
