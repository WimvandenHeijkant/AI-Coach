// Workouts with steps that an assistant makes, put in the Garmin calendar by the Garmin crawler.
// Removing only works for a workout from this table. Moving a planned workout to another day is in garminMoves.js.
import { z } from 'zod';
import * as db from './db/connection.js';

export const PREFIX = 'AI Coach: ';
export const MOST_PER_DAY = 5;     // made per calendar day, against a loop in an assistant
export const DAYS_AHEAD = 28;
const KINDS = { warmup: [1, 'warmup'], interval: [3, 'interval'], recovery: [4, 'recovery'], rest: [5, 'rest'], cooldown: [2, 'cooldown'] };
const SPORTS = { running: [1, 'running'], cycling: [2, 'cycling'] };
const pace = z.string().regex(/^\d{1,2}:[0-5]\d$/, 'pace as m:ss per km, such as 5:30');
const seconds = (p) => { const [m, s] = p.split(':').map(Number); return m * 60 + s; };

const target = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('heartRate'), low: z.number().int().min(60).max(220), high: z.number().int().min(60).max(220) }),
  z.strictObject({ type: z.literal('pace'), slowest: pace, fastest: pace }).describe('Per km. slowest is the larger number, such as 6:00, fastest 5:30'),
  z.strictObject({ type: z.literal('power'), low: z.number().int().min(30).max(1500), high: z.number().int().min(30).max(1500) }),
]).describe('Leave out for no target');
const step = z.strictObject({
  kind: z.enum(Object.keys(KINDS)),
  minutes: z.number().min(0.25).max(360).optional(),
  km: z.number().min(0.05).max(200).optional(),
  target: target.optional(),
  note: z.string().trim().max(100).optional().describe('Shown on the watch, short'),
}).describe('Give minutes or km; with neither, the step ends with the lap button');
const repeat = z.strictObject({
  repeat: z.number().int().min(2).max(50).describe('How many times'),
  steps: z.array(step).min(1).max(10),
});
export const newWorkout = {
  day: z.iso.date().describe('YYYY-MM-DD, today or later'),
  sport: z.enum(Object.keys(SPORTS)),
  name: z.string().trim().min(1).max(60).describe('Short, in the language of the user. "AI Coach: " is put in front'),
  description: z.string().trim().max(500).optional().describe('The aim, in the language of the user'),
  steps: z.array(z.union([step, repeat])).min(1).max(30),
  replaces: z.string().max(40).optional().describe('plannedId of the planned workout this takes the place of, from get_training_plan. It stays in Garmin and TrainingPeaks, and counts as skipped here.'),
};
export const newWorkoutShape = z.strictObject(newWorkout);

const explain = (message, status = 400) => Object.assign(new Error(message), { explain: true, status });

// Planned time, or null when a step ends with the lap button or by distance.
export function workoutSeconds(steps) {
  let total = 0;
  for (const s of steps) {
    const part = s.repeat ? workoutSeconds(s.steps) : s.minutes ? s.minutes * 60 : null;
    if (part == null) return null;
    total += s.repeat ? part * s.repeat : part;
  }
  return Math.round(total);
}

function checkStep(s) {
  if (s.minutes && s.km) throw explain('A step has minutes or km, not both.');
  const t = s.target;
  if (t && t.type !== 'pace' && t.low > t.high) throw explain(`A ${t.type} target has low above high.`);
  if (t?.type === 'pace' && (seconds(t.slowest) < seconds(t.fastest) || seconds(t.fastest) < 150 || seconds(t.slowest) > 1200)) {
    throw explain('A pace target needs slowest (the larger number) and fastest, between 2:30 and 20:00 per km.');
  }
}

// Garmin's own format, as its calendar and the watch use it.
export function toGarmin({ sport, name, description, steps }) {
  let order = 0;
  const sportType = { sportTypeId: SPORTS[sport][0], sportTypeKey: SPORTS[sport][1], displayOrder: SPORTS[sport][0] };
  const condition = (s) => (s.minutes ? [2, 'time', Math.round(s.minutes * 60)] : s.km ? [3, 'distance', Math.round(s.km * 1000)] : [1, 'lap.button', null]);
  const executable = (s) => {
    const [id, key, value] = condition(s), t = s.target;
    const [targetId, targetKey, one, two] = !t ? [1, 'no.target', null, null]
      : t.type === 'heartRate' ? [4, 'heart.rate.zone', t.low, t.high]
        : t.type === 'power' ? [2, 'power.zone', t.low, t.high]
          // metres per second, slowest first, as Garmin does it
          : [6, 'pace.zone', +(1000 / seconds(t.slowest)).toFixed(3), +(1000 / seconds(t.fastest)).toFixed(3)];
    return { type: 'ExecutableStepDTO', stepOrder: ++order, stepType: { stepTypeId: KINDS[s.kind][0], stepTypeKey: KINDS[s.kind][1] },
      endCondition: { conditionTypeId: id, conditionTypeKey: key }, endConditionValue: value,
      targetType: { workoutTargetTypeId: targetId, workoutTargetTypeKey: targetKey }, targetValueOne: one, targetValueTwo: two, description: s.note ?? null };
  };
  const convert = (s) => {
    if (!s.repeat) return executable(s);
    const group = { type: 'RepeatGroupDTO', stepOrder: ++order, stepType: { stepTypeId: 6, stepTypeKey: 'repeat' }, numberOfIterations: s.repeat,
      endCondition: { conditionTypeId: 7, conditionTypeKey: 'iterations' }, endConditionValue: s.repeat, smartRepeat: false };
    return { ...group, workoutSteps: s.steps.map(executable) };
  };
  const total = workoutSeconds(steps);
  return { workoutName: (PREFIX + name).slice(0, 80), description: description ?? null, sportType,
    ...(total && { estimatedDurationInSecs: total }), workoutSegments: [{ segmentOrder: 1, sportType, workoutSteps: steps.map(convert) }] };
}

// Everything that can be checked before it is made; also for a proposal that is only shown.
export async function checkWorkout(input, today, plannedDay) {
  const w = newWorkoutShape.parse(input);
  for (const s of w.steps) (s.repeat ? s.steps : [s]).forEach(checkStep);
  if (w.day < today) throw explain('The day has passed. Choose today or later.');
  const last = new Date(`${today}T00:00:00Z`); last.setUTCDate(last.getUTCDate() + DAYS_AHEAD);
  if (w.day > last.toISOString().slice(0, 10)) throw explain(`At most ${DAYS_AHEAD} days ahead.`);
  const seconds = workoutSeconds(w.steps);
  if (seconds > 6 * 3600) throw explain('At most 6 hours.');
  const from = w.replaces ? await plannedDay(w.replaces) : null;   // before the transaction: the portable version has one connection
  if (w.replaces && !from) throw explain('No planned entry with that plannedId. Get it from get_training_plan.', 404);
  return { w, seconds, from };
}

export async function createWorkout(input, by, today, plannedDay) {
  const { w, seconds, from } = await checkWorkout(input, today, plannedDay);
  const garmin = toGarmin(w);
  return db.tx(async (c) => {
    // one at a time, so the limit holds also with two calls at once
    await c.query('LOCK TABLE "CoachWorkouts" IN SHARE ROW EXCLUSIVE MODE');
    const { rows: [{ n }] } = await c.query(`SELECT count(*)::int AS n FROM "CoachWorkouts" WHERE "createdAt" >= date_trunc('day', now())`);
    if (n >= MOST_PER_DAY) throw explain(`No more than ${MOST_PER_DAY} new workouts a day.`, 429);
    const { rows: [row] } = await c.query(`INSERT INTO "CoachWorkouts" (day, name, sport, seconds, steps, garmin, replaces, "createdBy")
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::int, status`,
      [w.day, garmin.workoutName, w.sport, seconds, JSON.stringify(w.steps), JSON.stringify(garmin), w.replaces ?? null, by]);
    if (w.replaces) {
      await c.query(`INSERT INTO "PlanChanges" ("plannedId", "fromDay", day, outcome, note, "setBy", "replacedBy") VALUES ($1, $2, NULL, 'skipped', $3, $4, $5)
        ON CONFLICT ("plannedId") DO UPDATE SET "fromDay" = excluded."fromDay", day = NULL, outcome = 'skipped', note = excluded.note,
          "setBy" = excluded."setBy", "setAt" = now(), "replacedBy" = excluded."replacedBy"`,
      [w.replaces, from, `Replaced by ${garmin.workoutName}`, by, row.id]);
    }
    return { id: row.id, name: garmin.workoutName, day: w.day, sport: w.sport, minutes: seconds ? Math.round(seconds / 60) : null, status: row.status };
  });
}

// One of ours, by its own number, by plannedId (the calendar entry in Garmin), or as coach-<id> from the plan.
export async function ours(ref) {
  const id = /^coach-(\d{1,15})$/.exec(ref)?.[1];
  return db.queryOne(`SELECT id::int, status, replaces, name, day::text AS day FROM "CoachWorkouts"
    WHERE ${id ? 'id = $1' : '"scheduleId"::text = $1 OR id::text = $1'}`, [id ?? String(ref)]);
}

export async function removeWorkout(ref) {
  const w = await ours(ref);
  if (!w || w.status === 'removed') throw explain('That is not a workout made by AI Coach, so it cannot be removed here. Use change_plan with skip for others.', 404);
  // Not in Garmin yet: it never gets there. In Garmin, or on its way: the crawler takes it off.
  const next = ['waiting', 'failed'].includes(w.status) ? 'removed' : 'removing';
  await db.tx(async (c) => {
    await c.query(`UPDATE "CoachWorkouts" SET status = $2, "updatedAt" = now() WHERE id = $1`, [w.id, next]);
    await c.query('DELETE FROM "PlanChanges" WHERE "replacedBy" = $1', [w.id]);
  });
  return { id: w.id, name: w.name, day: w.day, status: next, replacedBackInPlan: w.replaces ?? null };
}

// For the plan: ours that are not on the Garmin calendar as copied yet. known: [{ id: workoutScheduleId, workoutId }] seen there.
export async function pendingWorkouts(range, known) {
  const { rows } = await db.query(`SELECT id::int, day::text AS day, name, sport, seconds, status, "scheduleId"::text AS "scheduleId",
      "workoutId"::text AS "workoutId", problem
    FROM "CoachWorkouts" WHERE day BETWEEN $1 AND $2 AND status IN ('waiting', 'sending', 'scheduled', 'failed')`, range);
  const byWorkout = new Map(known.filter((p) => p.workoutId).map((p) => [String(p.workoutId), String(p.id)]));
  const schedules = new Set(known.map((p) => String(p.id)));
  for (const w of rows) {
    // Garmin did not say where in the calendar it went: now it shows
    if (!w.scheduleId && w.workoutId && byWorkout.has(w.workoutId)) {
      w.scheduleId = byWorkout.get(w.workoutId);
      await db.query('UPDATE "CoachWorkouts" SET "scheduleId" = $2 WHERE id = $1 AND "scheduleId" IS NULL', [w.id, w.scheduleId]);
    }
  }
  return rows.filter((w) => !(w.scheduleId && schedules.has(w.scheduleId)))
    .map((w) => ({ id: `coach-${w.id}`, day: w.day, name: w.name, sport: w.sport, seconds: w.seconds, training: true,
      note: w.problem ?? null, coach: w.status }));
}

// ── for the Garmin crawler ──────────────────────────────────────────────
// The next thing to do in Garmin, or null. A workout that was being sent for 10 minutes did not get an answer:
// it may or may not be in Garmin, so it is not sent again.
export async function nextChore() {
  await db.query(`UPDATE "CoachWorkouts" SET status = 'failed', problem = 'No answer from the crawler. Look in Garmin Connect whether it is there.', "updatedAt" = now()
    WHERE status = 'sending' AND "updatedAt" < now() - interval '10 minutes'`);
  const row = await db.queryOne(`UPDATE "CoachWorkouts" SET status = CASE status WHEN 'waiting' THEN 'sending' ELSE status END, "updatedAt" = now()
    WHERE id = (SELECT id FROM "CoachWorkouts" WHERE status IN ('waiting', 'removing') ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id::int, status, day::text AS day, garmin, "workoutId"::text AS "workoutId", "scheduleId"::text AS "scheduleId"`);
  if (!row) return null;
  return row.status === 'removing'
    ? { command: 'remove_workout', id: row.id, workoutId: row.workoutId, scheduleId: row.scheduleId }
    : { command: 'add_workout', id: row.id, day: row.day, workout: row.garmin };
}
export const choreWaiting = async () => Boolean(await db.queryOne(`SELECT 1 FROM "CoachWorkouts" WHERE status IN ('waiting', 'removing')
  UNION ALL SELECT 1 FROM "GarminMoves" WHERE status = 'waiting'
  UNION ALL SELECT 1 FROM "PlannedRoutes" WHERE status IN ('waiting', 'removing') LIMIT 1`));

export async function choreDone(id, { ok, workoutId = null, scheduleId = null, problem = null }) {
  const row = await db.queryOne('SELECT status FROM "CoachWorkouts" WHERE id = $1', [id]);
  if (!row) return;
  // Could not be taken off: it stays in Garmin, and is shown with the problem. Removing it again tries once more.
  const status = row.status === 'removing' ? (ok ? 'removed' : 'scheduled') : ok ? 'scheduled' : 'failed';
  await db.query(`UPDATE "CoachWorkouts" SET status = $2, "workoutId" = COALESCE($3, "workoutId"), "scheduleId" = COALESCE($4, "scheduleId"),
    problem = $5, "updatedAt" = now() WHERE id = $1`, [id, status, workoutId, scheduleId, ok ? null : String(problem ?? 'Garmin refused it').slice(0, 300)]);
}
