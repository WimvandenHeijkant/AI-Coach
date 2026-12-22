// A planned workout moved to another day in the Garmin calendar itself, also one from TrainingPeaks.
// Only after the user agreed. The Garmin crawler does it; TrainingPeaks is not told and keeps its own day.
import { z } from 'zod';
import * as db from './db/connection.js';
import { DAYS_AHEAD } from './coachWorkouts.js';
import { MOST_DAYS } from './planChanges.js';

export const MOST_PER_DAY = 10;   // moves asked per calendar day, against a loop in an assistant
const SCHEDULE = /^\d{1,20}$/;

export const garminMove = {
  plannedId: z.string().max(40).describe('The planned workout, from get_training_plan'),
  toDay: z.iso.date().describe('YYYY-MM-DD, today or later'),
  note: z.string().trim().min(1).max(500).optional().describe('Short: why, in the words of the user'),
};

const explain = (message, status = 400) => Object.assign(new Error(message), { explain: true, status });
const addDays = (day, n) => new Date(Date.parse(day) + n * 86400e3).toISOString().slice(0, 10);

// Where Garmin has it now: the calendar as last copied, unless a move here is newer than that copy.
async function whereNow(plannedId) {
  const row = await db.queryOne(
    `SELECT e->>'calendarDate' AS day, e#>>'{workout,workoutName}' AS name, r."fetchedAt" AS at
     FROM "RawRecords" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload) = 'array' THEN r.payload ELSE '[]' END) e
     WHERE r.source = 'garmin' AND r.kind = 'scheduled_workouts' AND r.status = 'ok' AND e->>'workoutScheduleId' = $1
     ORDER BY r."fetchedAt" DESC LIMIT 1`, [plannedId]);
  if (!row) return null;
  const moved = await db.queryOne(`SELECT "toDay"::text AS day FROM "GarminMoves" WHERE "plannedId" = $1 AND status = 'moved' AND "updatedAt" > $2
    ORDER BY id DESC LIMIT 1`, [plannedId, row.at]);
  return { day: moved?.day ?? row.day, copied: row.day, name: row.name };
}

export async function moveInGarmin({ plannedId, toDay, note }, by, today) {
  if (plannedId.startsWith('coach-')) throw explain('That workout is still on its way to Garmin. Remove it and make it again for the other day.');
  if (plannedId.startsWith('own-')) throw explain('That entry was added in AI Coach and is not in Garmin. Use change_plan with move.');
  if (!SCHEDULE.test(plannedId)) throw explain('No planned entry with that plannedId. Get it from get_training_plan.', 404);
  const now = await whereNow(plannedId);
  if (!now) throw explain('That workout is not in the Garmin calendar as last copied. Only workouts in the Garmin calendar can be moved there.', 404);
  if (toDay < today) throw explain('The new day must be today or later.');
  if (toDay > addDays(today, DAYS_AHEAD)) throw explain(`At most ${DAYS_AHEAD} days ahead.`);
  if (now.day < addDays(today, -MOST_DAYS)) throw explain(`Only workouts of the last ${MOST_DAYS} days or later can be moved.`);
  if (now.day === toDay) throw explain('It is already on that day in Garmin.');
  return db.tx(async (c) => {
    await c.query('LOCK TABLE "GarminMoves" IN SHARE ROW EXCLUSIVE MODE');
    const { rows: [{ n, busy }] } = await c.query(`SELECT count(*) FILTER (WHERE "createdAt" >= date_trunc('day', now()))::int AS n,
      count(*) FILTER (WHERE "plannedId" = $1 AND status IN ('waiting', 'sending'))::int AS busy FROM "GarminMoves"`, [plannedId]);
    if (busy) throw explain('That workout is already being moved. Wait a few minutes.', 409);
    if (n >= MOST_PER_DAY) throw explain(`No more than ${MOST_PER_DAY} moves a day.`, 429);
    const { rows: [row] } = await c.query(`INSERT INTO "GarminMoves" ("plannedId", name, "fromDay", "toDay", note, "createdBy")
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::int, status`, [plannedId, now.name, now.day, toDay, note ?? null, by]);
    // So the plan here shows it on the new day straight away. When Garmin's calendar is copied again, it is there by itself.
    if (toDay === now.copied) await c.query('DELETE FROM "PlanChanges" WHERE "plannedId" = $1', [plannedId]);   // back where the copy has it
    else await c.query(`INSERT INTO "PlanChanges" ("plannedId", "fromDay", day, outcome, note, "setBy") VALUES ($1, $2, $3, NULL, $4, $5)
      ON CONFLICT ("plannedId") DO UPDATE SET "fromDay" = excluded."fromDay", day = excluded.day, outcome = NULL, note = COALESCE(excluded.note, "PlanChanges".note),
        "setBy" = excluded."setBy", "setAt" = now(), "replacedBy" = NULL`, [plannedId, now.day, toDay, note ?? null, by]);
    return { id: row.id, plannedId, name: now.name, fromDay: now.day, toDay, status: row.status };
  });
}

// Back to the day it had before the last move here.
export async function moveBack(plannedId, by, today) {
  const last = await db.queryOne(`SELECT "fromDay"::text AS day FROM "GarminMoves" WHERE "plannedId" = $1 AND status = 'moved' ORDER BY id DESC LIMIT 1`, [plannedId]);
  if (!last) throw explain('That workout was not moved in Garmin from here.', 404);
  if (last.day < today) throw explain('Its old day has passed. Move it to another day instead.');
  return moveInGarmin({ plannedId, toDay: last.day, note: 'Moved back' }, by, today);
}

// For the plan: the latest move of each, by plannedId.
export async function movesOf(plannedIds) {
  if (!plannedIds.length) return new Map();
  const { rows } = await db.query(`SELECT DISTINCT ON ("plannedId") "plannedId", "fromDay"::text AS "fromDay", "toDay"::text AS "toDay", status, problem
    FROM "GarminMoves" WHERE "plannedId" = ANY($1) ORDER BY "plannedId", id DESC`, [plannedIds]);
  return new Map(rows.map(({ plannedId, ...m }) => [plannedId, m]));
}

// ── for the Garmin crawler ──────────────────────────────────────────────
export async function nextMove() {
  await db.query(`UPDATE "GarminMoves" SET status = 'failed', problem = 'No answer from the crawler. Look in Garmin Connect on which day it is.', "updatedAt" = now()
    WHERE status = 'sending' AND "updatedAt" < now() - interval '10 minutes'`);
  const row = await db.queryOne(`UPDATE "GarminMoves" SET status = 'sending', "updatedAt" = now()
    WHERE id = (SELECT id FROM "GarminMoves" WHERE status = 'waiting' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id::int, "plannedId", "toDay"::text AS day`);
  return row && { command: 'move_workout', id: `move-${row.id}`, scheduleId: row.plannedId, day: row.day };
}

export async function moveDone(id, { ok, problem = null }) {
  await db.query(`UPDATE "GarminMoves" SET status = $2, problem = $3, "updatedAt" = now() WHERE id = $1 AND status = 'sending'`,
    [id, ok ? 'moved' : 'failed', ok ? null : String(problem ?? 'Garmin refused it').slice(0, 300)]);
}
