// What the main page shows besides the charts: what is next, today so far, last night and the last 7 days.
import * as db from './db/connection.js';
import { loadFocus } from './load.js';
import { sportGroup } from './sports.js';
import { addDays, loadPlan, today } from './training.js';

const STAGES = ['deep', 'light', 'rem', 'awake'];   // Garmin's activityLevel 0 to 3
const clock = (ms) => new Date(ms).toISOString().slice(11, 16);
const gmt = (text) => Date.parse(`${text.replace(/\.\d+$/, '')}Z`);

// The stages of a night, in seconds from its start. Null without stages.
export function hypnogram(payload) {
  const d = payload?.dailySleepDTO, start = d?.sleepStartTimestampGMT, end = d?.sleepEndTimestampGMT;
  const parts = (Array.isArray(payload?.sleepLevels) ? payload.sleepLevels : [])
    .filter((l) => STAGES[l.activityLevel] && l.startGMT && l.endGMT)
    .map((l) => ({ stage: STAGES[l.activityLevel], from: (gmt(l.startGMT) - start) / 1000, to: (gmt(l.endGMT) - start) / 1000 }));
  if (!parts.length || !(end > start)) return null;
  return { start: clock(d.sleepStartTimestampLocal ?? start), end: clock(d.sleepEndTimestampLocal ?? end), seconds: (end - start) / 1000, parts };
}

// The night that ended on `day`, or the latest one until then.
export async function loadNight(day, exact = true) {
  const row = await db.queryOne(`SELECT key AS day, payload FROM "RawRecords" WHERE source = 'garmin' AND kind = 'sleep' AND status = 'ok'
    AND day BETWEEN $1 AND $2 AND json_number(payload, 'dailySleepDTO', 'sleepTimeSeconds') > 0 ORDER BY day DESC LIMIT 1`, [exact ? day : addDays(day, -6), day]);
  if (!row) return null;
  const d = row.payload.dailySleepDTO;
  return { day: row.day, score: d.sleepScores?.overall?.value ?? null, asleep: d.sleepTimeSeconds, stages: hypnogram(row.payload) };
}

const KINDS = { running: 'runs', cycling: 'rides', walking: 'walks', swimming: 'swims' };
// Activities by kind; everything that is not about distance is a workout.
export function byKind(activities) {
  const kinds = new Map();
  for (const a of activities) {
    const id = KINDS[sportGroup(a.type)] ?? 'workouts', k = kinds.get(id) ?? { id, count: 0, km: 0, seconds: 0 };
    kinds.set(id, { id, count: k.count + 1, km: k.km + (a.km ?? 0), seconds: k.seconds + (a.seconds ?? 0) });
  }
  return ['runs', 'rides', 'swims', 'walks', 'workouts'].map((id) => kinds.get(id)).filter(Boolean);
}

export async function loadHome() {
  const now = today(), weekAgo = addDays(now, -6), monday = addDays(now, -((new Date(now).getUTCDay() + 6) % 7));
  const n = (name) => `json_number(payload, '${name}')::float`;
  const summary = `FROM "RawRecords" WHERE source = 'garmin' AND kind = 'daily_summary' AND status = 'ok'`;
  const [plan, focus, sleep, day, week, average, vo2, activities] = await Promise.all([
    loadPlan(now, addDays(now, 10)), loadFocus(now), loadNight(now, false),
    db.queryOne(`SELECT day::text AS day, ${n('totalSteps')} AS steps, ${n('dailyStepGoal')} AS "stepGoal", ${n('intensityMinutesGoal')} AS "intensityGoal",
      ${n('bodyBatteryMostRecentValue')} AS battery, ${n('bodyBatteryChargedValue')} AS charged, ${n('bodyBatteryDrainedValue')} AS drained
      ${summary} AND day BETWEEN $1 AND $2 ORDER BY day DESC LIMIT 1`, [weekAgo, now]),
    // Garmin counts a vigorous minute twice, per week from Monday.
    db.queryOne(`SELECT sum(coalesce(${n('moderateIntensityMinutes')}, 0) + 2 * coalesce(${n('vigorousIntensityMinutes')}, 0))::float AS minutes ${summary} AND day BETWEEN $1 AND $2`, [monday, now]),
    // Steps without today, which is not over yet; Garmin does the same.
    db.queryOne(`SELECT avg(v.steps) FILTER (WHERE v.day < $2)::float AS steps, avg(v."sleepScore")::float AS "sleepScore", avg(v."sleepSeconds")::float AS "sleepSeconds", avg(v."restingHeartRate")::float AS "restingHeartRate"
      FROM "DailyValues" v WHERE v.day BETWEEN $1 AND $2`, [weekAgo, now]),
    db.queryOne(`SELECT json_number(payload, 'mostRecentVO2Max', 'generic', 'vo2MaxValue')::float AS value, payload#>>'{mostRecentVO2Max,generic,calendarDate}' AS day
      FROM "RawRecords" WHERE source = 'garmin' AND kind = 'training_status' AND status = 'ok' AND json_number(payload, 'mostRecentVO2Max', 'generic', 'vo2MaxValue') IS NOT NULL ORDER BY "RawRecords".day DESC LIMIT 1`),
    db.query(`SELECT type, "distanceKm"::float AS km, "durationSeconds"::float AS seconds FROM "Activities" WHERE day BETWEEN $1 AND $2`, [weekAgo, now]),
  ]);
  const open = plan.entries.filter((e) => e.status === 'planned' || (e.status === 'other' && e.day >= now));
  return { today: now, done: plan.entries.filter((e) => e.day === now && e.activities.length), next: open.filter((e) => e.day === open[0].day),
    focus, sleep, day, intensity: { minutes: week?.minutes ?? null, goal: day?.intensityGoal ?? null }, vo2max: vo2 ?? null, last7: { ...average, kinds: byKind(activities.rows) } };
}
