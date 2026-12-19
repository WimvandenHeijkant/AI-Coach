// Training load and recovery, for the GUI and the MCP server.
import * as db from './db/connection.js';
import { classify } from './classify.js';
import { sportGroup } from './sports.js';
import { addDays, loadRuns, loadTrends, today } from './training.js';

// Garmin numbers its messages: MAINTAINING_2 is one of several texts about MAINTAINING.
const word = (phrase) => phrase?.replace(/_\d+$/, '').toLowerCase() ?? null;

// The status is the first part of a message such as MAINTAINING_AER_LOW_SHORT.
const STATUS = /^(no_status|detraining|unproductive|overreaching|maintaining|recovery|peaking|productive|strained|paused)/;
export const trainingStatus = (phrase) => word(phrase)?.match(STATUS)?.[1] ?? word(phrase);

// Which part of the load focus an activity counts for, from the benefit Garmin gives it.
const EFFORT = { recovery: 'lowAerobic', aerobic_base: 'lowAerobic', tempo: 'highAerobic', lactate_threshold: 'highAerobic', vo2max: 'highAerobic', anaerobic_capacity: 'anaerobic', speed: 'anaerobic' };
export const effort = (benefit) => EFFORT[benefit] ?? 'unknown';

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
  return rows.map((r) => ({ ...r, loadStatus: word(r.loadStatus), trainingStatus: trainingStatus(r.trainingStatus) }));
}

// The load of the last 4 weeks by kind of effort, each with Garmin's target. As it was on `to`.
// Null when Garmin has none, or when the week before that day is not in yet.
export async function loadFocus(to = today()) {
  const row = await db.queryOne(
    `SELECT b.value AS focus FROM "RawRecords" r
     CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(r.payload#>'{mostRecentTrainingLoadBalance,metricsTrainingLoadBalanceDTOMap}') = 'object'
       THEN r.payload#>'{mostRecentTrainingLoadBalance,metricsTrainingLoadBalanceDTOMap}' ELSE '{}' END) b
     WHERE r.source = 'garmin' AND r.kind = 'training_status' AND r.status = 'ok' AND r.day BETWEEN $1::date - 6 AND $1
     ORDER BY r.day DESC, (b.value->>'primaryTrainingDevice' = 'true') DESC NULLS LAST LIMIT 1`, [to]);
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
    `SELECT a.source, a.id, a.day::text AS day, a.name, a.type, a."distanceKm"::float AS km, a."durationSeconds"::float AS seconds, a."averageHeartRate"::float AS "heartRate",
            a."trainingLoad"::float AS load, a."workoutId", a."aboveZone1Seconds"::float, a.label, a."labelBy", lower(r.payload->>'trainingEffectLabel') AS benefit
     FROM "Activities" a JOIN "RawRecords" r ON r.source = a.source AND r.kind = 'activity' AND r.key = a.id
     WHERE a.day BETWEEN $1 AND $2 ORDER BY a."startTime"`, [from, to]);
  return rows.map((a) => ({ source: a.source, id: a.id, day: a.day, name: a.name, sport: sportGroup(a.type), km: a.km, seconds: a.seconds,
    load: a.load ?? 0, as: classify(a).as, benefit: a.benefit === 'unknown' ? null : a.benefit, effort: effort(a.benefit) }));
}

// ── for the dashboard ────────────────────────────────────────────────────
// `from` before year 1000 means from the beginning. Then there is nothing before it to compare with.
const firstDay = async (sql) => (await db.queryOne(sql)).day ?? today();
const start = (from, first) => (from < '1000' ? first : from);
const before = (from, to) => {
  const length = Math.round((Date.parse(to) - Date.parse(from)) / 86400e3) + 1;
  return [addDays(from, -length), addDays(from, -1), length];
};

export async function loadPeriod(asked, to) {
  const { syncedFrom, ...first } = await db.queryOne(`SELECT (SELECT min(day)::text FROM "Activities") AS "syncedFrom",
    (SELECT min(day)::text FROM "RawRecords" WHERE source = 'garmin' AND kind = 'training_load' AND status = 'ok') AS load`);
  const firstKnown = [syncedFrom, first.load].filter(Boolean).sort()[0] ?? today(), from = start(asked, firstKnown);
  const [balance, focus, nights, exercise] = await Promise.all([loadBalance(from, to), loadFocus(to), loadNights(addDays(to, -6), to), exerciseLoad(from, to)]);
  return { from, to, today: today(), firstDay: firstKnown, syncedFrom, balance, focus, nights, exercise };
}

export async function recoveryPeriod(asked, to) {
  const first = await firstDay(`SELECT min(day)::text AS day FROM "RawRecords" WHERE source = 'garmin' AND kind IN ('sleep', 'daily_summary') AND status = 'ok'`);
  const from = start(asked, first), [earlier, until, length] = before(from, to);
  const days = async (a, b) => {
    const [nights, resting] = await Promise.all([loadNights(a, b), db.query(
      `SELECT day::text AS day, json_number(payload, 'restingHeartRate')::float AS value FROM "RawRecords"
       WHERE source = 'garmin' AND kind = 'daily_summary' AND status = 'ok' AND day BETWEEN $1 AND $2 AND json_number(payload, 'restingHeartRate') > 0`, [a, b])]);
    const rows = new Map(nights.map((n) => [n.day, n]));
    for (const r of resting.rows) rows.set(r.day, { ...rows.get(r.day), day: r.day, restingHeartRate: r.value });
    return [...rows.values()].sort((x, y) => x.day.localeCompare(y.day));
  };
  const [nights, old] = await Promise.all([days(from, to), asked === from ? days(earlier, until) : []]);
  return { from, to, today: today(), firstDay: first, nights, before: averages(old, length) };
}

// Averages to compare with. Only from a period that was measured for at least half.
export function averages(rows, length) {
  return Object.fromEntries(['sleepScore', 'sleepSeconds', 'hrv', 'restingHeartRate'].map((key) => {
    const values = rows.map((r) => r[key]).filter((v) => v != null);
    return [key, values.length * 2 >= length ? values.reduce((n, v) => n + v, 0) / values.length : null];
  }));
}

export async function runningPeriod(asked, to) {
  const first = await firstDay(`SELECT min(day)::text AS day FROM "Activities" WHERE type LIKE '%running%'`), from = start(asked, first), [earlier, until] = before(from, to);
  const [trends, runsBefore] = await Promise.all([loadTrends(from, to), asked === from && first <= earlier ? loadRuns(earlier, until) : null]);
  return { ...trends, from, to, firstDay: first, runsBefore };
}
