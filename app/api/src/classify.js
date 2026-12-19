// Training, or movement that happened to be recorded (cycling to school, a
// walk)? Both count, but not as the same thing. This makes a proposal; what the
// athlete chose always wins.
import * as db from './db/connection.js';
import { sportGroup } from './sports.js';

// Sports that can also be a way to get somewhere. Others you only record on purpose,
// and heart rate says little about them: yoga and strength stay low.
const EVERYDAY = new Set(['cycling', 'walking', 'other', 'uncategorized']);
const MIN_RUN = 10, EFFORT_MINUTES = 10, LOAD = 35, UNSURE_LOAD = [28, 45], LONG = 45;

// a: { type, seconds, heartRate, load, aboveZone1Seconds, workoutId, label, labelBy }
export function classify(a) {
  if (a.label) return { as: a.label, by: a.labelBy === 'You' ? 'you' : a.labelBy, sure: true, reason: 'Set by hand' };
  const propose = (as, reason, sure = true) => ({ as, by: 'automatic', sure, reason });
  const sport = sportGroup(a.type), minutes = Math.round((a.seconds ?? 0) / 60), effort = Math.round((a.aboveZone1Seconds ?? 0) / 60), load = Math.round(a.load ?? 0);
  if (a.workoutId != null) return propose('training', 'Started from a workout');
  if (sport === 'running') return minutes >= MIN_RUN ? propose('training', 'A run') : propose('movement', `Only ${minutes} min`, false);
  if (!EVERYDAY.has(sport) || /indoor|virtual/.test(a.type)) return propose('training', 'A sport you only record on purpose');
  if (a.heartRate == null) return propose(minutes >= LONG ? 'training' : 'movement', `${minutes} min, without heart rate`, false);
  const facts = `${minutes} min, ${effort} min above zone 1, load ${load}`;
  const sure = load < UNSURE_LOAD[0] ? effort < EFFORT_MINUTES : load >= UNSURE_LOAD[1] || effort >= 2 * EFFORT_MINUTES;
  return propose(effort >= EFFORT_MINUTES || load >= LOAD ? 'training' : 'movement', facts, sure);
}

// label: training, movement, or null to go back to the proposal. Returns the ids that exist.
export async function setLabel(source, ids, label, by) {
  const known = (await db.query('SELECT id FROM "Activities" WHERE source = $1 AND id = ANY($2)', [source, ids])).rows.map((r) => r.id);
  if (label) {
    await db.query(`INSERT INTO "ActivityLabels" (source, "activityId", label, "setBy") SELECT $1, unnest($2::text[]), $3, $4
      ON CONFLICT (source, "activityId") DO UPDATE SET label = excluded.label, "setBy" = excluded."setBy", "setAt" = now()`, [source, known, label, by]);
  } else await db.query('DELETE FROM "ActivityLabels" WHERE source = $1 AND "activityId" = ANY($2)', [source, known]);
  return known;
}
