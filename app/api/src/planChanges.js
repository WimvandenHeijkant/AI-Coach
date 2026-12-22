// The athlete's own changes to the plan, kept here only. Nothing goes to Garmin or TrainingPeaks:
// a workout that replaces one is made in coachWorkouts.js.
import { z } from 'zod';
import * as db from './db/connection.js';
import { ours, removeWorkout } from './coachWorkouts.js';

export const MOST_DAYS = 21;   // loadPlan looks this far around a period
const day = z.iso.date();
const OWN = /^own-(\d{1,15})$/;

export const planChange = {
  action: z.enum(['move', 'skip', 'done', 'add', 'undo', 'remove']).describe(
    'move: to another day. skip: will not be done, on purpose. done: was done but not recorded. add: something that is not in the plan. undo: back to the original plan. remove: delete something that was added with add.'),
  plannedId: z.string().max(40).optional().describe('Which planned entry, from get_training_plan or comingUp. For everything except add.'),
  toDay: day.optional().describe('YYYY-MM-DD. For move and add: the new day. For done: the day it was done, if not the planned day.'),
  name: z.string().trim().min(1).max(200).optional().describe('For add: what it is, in the language of the user'),
  sport: z.string().trim().toLowerCase().regex(/^[a-z][a-z_ ]{0,39}$/).optional().describe('For add: running, cycling, strength, yoga, sauna and so on, in English'),
  minutes: z.number().int().min(1).max(1440).optional().describe('For add: how long'),
  training: z.boolean().optional().describe('For add: true for training, false for something else such as a sauna, massage or rest'),
  note: z.string().trim().min(1).max(500).optional().describe('Short: why or what changed, in the words of the user'),
};

const explain = (message, status = 400) => Object.assign(new Error(message), { explain: true, status });
const own = (id) => `own-${id}`;

export async function changePlan({ action, plannedId, toDay, name, sport, minutes, training, note }, by, today) {
  if (action === 'add') {
    if (!toDay || !name || !sport || training == null) throw explain('add needs toDay, name, sport and training.');
    const row = await db.queryOne(`INSERT INTO "PlanItems" (day, name, sport, seconds, training, note, "createdBy") VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [toDay, name, sport.replaceAll(' ', '_'), minutes ? minutes * 60 : null, training, note ?? null, by]);
    return { plannedId: own(row.id), day: toDay };
  }
  if (!plannedId) throw explain(`${action} needs plannedId. Get it from get_training_plan.`);
  if (action === 'undo') {
    const gone = await db.queryOne('DELETE FROM "PlanChanges" WHERE "plannedId" = $1 RETURNING "fromDay"::text AS day', [plannedId]);   // a replacing workout stays; remove it with remove_garmin_workout
    if (!gone) throw explain('That entry has no change to undo.', 404);
    return { plannedId, day: gone.day };
  }
  if (action === 'remove') {
    // a workout made for Garmin: also taken off the Garmin calendar
    if (await ours(plannedId)) return { ...await removeWorkout(plannedId), plannedId };
    const id = OWN.exec(plannedId)?.[1];
    const gone = id && await db.queryOne(`WITH c AS (DELETE FROM "PlanChanges" WHERE "plannedId" = $2)
      DELETE FROM "PlanItems" WHERE id = $1 RETURNING day::text AS day`, [id, plannedId]);
    if (!gone) throw explain('Only something that was added here can be removed. Use skip for a workout from the plan.', 404);
    return { plannedId, day: gone.day };
  }
  if (plannedId.startsWith('coach-')) throw explain('That workout is still on its way to Garmin. Use remove to take it away.');
  const fromDay = await plannedDay(plannedId);
  if (!fromDay) throw explain('No planned entry with that plannedId.', 404);
  if (action === 'move' && !toDay) throw explain('move needs toDay.');
  if (action === 'skip' && toDay) throw explain('skip has no toDay. Use move for another day.');
  if (toDay && Math.abs(Date.parse(toDay) - Date.parse(fromDay)) > MOST_DAYS * 86400e3) throw explain(`An entry can move at most ${MOST_DAYS} days.`);
  const old = await db.queryOne('SELECT day::text AS day, note FROM "PlanChanges" WHERE "plannedId" = $1 AND "fromDay" = $2', [plannedId, fromDay]);
  const outcome = { skip: 'skipped', done: 'done', move: null }[action];
  const moved = toDay ?? old?.day ?? null, to = moved === fromDay ? null : moved;
  if (outcome === 'done' && (to ?? fromDay) > today) throw explain('That day is still to come. Give the day it was done as toDay.');
  if (!to && !outcome) {   // moved back to where it was
    await db.query('DELETE FROM "PlanChanges" WHERE "plannedId" = $1', [plannedId]);
    return { plannedId, day: fromDay };
  }
  await db.query(`INSERT INTO "PlanChanges" ("plannedId", "fromDay", day, outcome, note, "setBy") VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT ("plannedId") DO UPDATE SET "fromDay" = excluded."fromDay", day = excluded.day, outcome = excluded.outcome, note = excluded.note,
      "setBy" = excluded."setBy", "setAt" = now()`, [plannedId, fromDay, to, outcome, note ?? old?.note ?? null, by]);
  return { plannedId, day: to ?? fromDay };
}

// Where the plan has it now, before any change here.
export async function plannedDay(plannedId) {
  const id = OWN.exec(plannedId)?.[1];
  if (id) return (await db.queryOne('SELECT day::text AS day FROM "PlanItems" WHERE id = $1', [id]))?.day;
  const row = await db.queryOne(
    `SELECT day FROM (
       SELECT 1 AS rank, r."fetchedAt" AS at, e->>'calendarDate' AS day
       FROM "RawRecords" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload) = 'array' THEN r.payload ELSE '[]' END) e
       WHERE r.source = 'garmin' AND r.kind = 'scheduled_workouts' AND r.status = 'ok' AND e->>'workoutScheduleId' = $1
       UNION ALL
       SELECT 2, "fetchedAt", payload->>'calendarDate' FROM "RawRecords"
       WHERE source = 'garmin' AND kind = 'planned_workout' AND status = 'ok' AND key = $1) q
     ORDER BY rank, at DESC LIMIT 1`, [plannedId]);
  return row?.day;
}

export async function planChangesBetween(range) {
  const [items, changes] = await Promise.all([
    db.query('SELECT id, day::text AS day, name, sport, seconds, training, note FROM "PlanItems" WHERE day BETWEEN $1 AND $2 ORDER BY id', range),
    db.query(`SELECT c."plannedId", c."fromDay"::text AS "fromDay", c.day::text AS day, c.outcome, c.note, w.name AS "replacedBy"
      FROM "PlanChanges" c LEFT JOIN "CoachWorkouts" w ON w.id = c."replacedBy" WHERE c."fromDay" BETWEEN $1 AND $2`, range),
  ]);
  return { items: items.rows.map((i) => ({ ...i, id: own(i.id) })), changes: changes.rows };
}
