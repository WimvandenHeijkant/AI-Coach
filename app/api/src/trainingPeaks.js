// TrainingPeaks, read only, from two places: its calendar feed (a few days back, two weeks ahead) and the Workout Summary
// export (CSV) for the history. It adds to Garmin's calendar what TrainingPeaks does not send there, and the description and
// comments of what it does send. Before AI Coach kept Garmin's calendar, the export is the plan itself.
import { createHash } from 'node:crypto';
import * as db from './db/connection.js';

const words = (text) => (text ?? '').toLowerCase().replace(/^(bike|run|swim|strength|other|walk|brick|xc-ski|rowing|mtb|day off|note|custom)\s*[:-]\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();
// The same workout: the names are alike, as TrainingPeaks gives its title to Garmin.
export const alike = (a, b) => { const x = words(a), y = words(b); return Boolean(x && y && (x === y || x.includes(y) || y.includes(x))); };

const SPORTS = [[/^(bike|mtb|cycl)/i, 'cycling'], [/^run/i, 'running'], [/^swim/i, 'swimming'], [/^strength/i, 'strength'], [/^walk/i, 'walking'], [/^day off|^rest/i, 'rest']];
export const sportOf = (title) => SPORTS.find(([re]) => re.test(title ?? ''))?.[1] ?? null;
// Not a workout: a day off, a note, or something of your own such as a trip.
const NOT_TRAINING = /^(day off|note|custom|rest)$/i;

// ---- the feed

// The feed adds its numbers to the description: "Planned Time: 1:20", "Actual Distance: 29.77 km".
const NUMBERS = /^(Workout type: .*|[A-Z][A-Za-z ]{1,30}: [\d:.,]+( [a-z/]+)?)$/;
const hours = (text) => { const m = /^(\d+):(\d{2})$/.exec(text ?? ''); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null; };

export function fromFeed(key, day, p) {
  const text = p.description ?? '';
  const line = (name) => new RegExp(`^${name}: (.*)$`, 'm').exec(text)?.[1] ?? null;
  return {
    uid: key, day: p.day ?? day, title: p.title ?? null, sport: sportOf(p.title), from: 'feed',
    description: text.split('\n').filter((l) => !NUMBERS.test(l.trim())).join('\n').trim() || null,
    plannedSeconds: hours(line('Planned Time')), recorded: Boolean(line('Actual Time')),
    planned: Boolean(line('Planned Time')) || !line('Actual Time'), training: !NOT_TRAINING.test((p.title ?? '').split(':')[0]),
    coachComments: [], athleteComments: [],
  };
}

// ---- the export

// RFC 4180: quoted fields, "" inside them, line breaks inside quotes.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [head = [], ...body] = rows;
  const names = head.map((h) => h.replace(/^\uFEFF/, '').trim());
  return body.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ''])));
}

const NEEDED = ['Title', 'WorkoutType', 'WorkoutDay'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The rows of an export as records. The same workout in two exports (they overlap at their edges) gets the same key.
export function exportRecords(text) {
  const rows = parseCsv(text);
  if (!rows.length || NEEDED.some((n) => !(n in rows[0]))) {
    throw Object.assign(new Error('This is not a Workout Summary export of TrainingPeaks. Export it under Settings, Export Data, Workout Summary.'), { status: 400, explain: true });
  }
  const seen = new Map();
  return rows.filter((r) => DAY.test(r.WorkoutDay)).map((r) => {
    const same = `${r.WorkoutDay}|${r.WorkoutType}|${r.Title}`;
    const n = (seen.get(same) ?? 0) + 1;
    seen.set(same, n);
    const json = JSON.stringify(r);
    return { kind: 'tp_workout', key: createHash('sha256').update(`${same}|${n}`).digest('hex').slice(0, 24), day: r.WorkoutDay,
      status: 'ok', payload: r, hash: createHash('sha256').update(json).digest('hex') };
  });
}

// " *28/08/2022 Name: text*", one or more. The name is left out: it is yours, or your coach's.
export function comments(text) {
  const out = [], re = /\*\s*(\d{2})\/(\d{2})\/(\d{4})\s+[^:*\n]{1,80}:\s*([\s\S]*?)\s*\*(?=\s*\*\s*\d{2}\/|\s*$)/g;
  for (const m of (text ?? '').matchAll(re)) out.push({ day: `${m[3]}-${m[2]}-${m[1]}`, text: m[4].trim() });
  return out.length || !(text ?? '').trim() ? out : [{ day: null, text: text.trim() }];
}

const number = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const TYPES = { bike: 'cycling', mtb: 'cycling', run: 'running', swim: 'swimming', strength: 'strength', walk: 'walking', 'day off': 'rest' };

export function fromExport(key, p) {
  const plannedSeconds = number(p.PlannedDuration) ? Math.round(number(p.PlannedDuration) * 3600) : null;
  const recorded = Boolean(number(p.TimeTotalInHours) || number(p.DistanceInMeters));
  const coach = comments(p.CoachComments), description = p.WorkoutDescription?.trim() || null;
  return {
    uid: key, day: p.WorkoutDay, title: p.Title || p.WorkoutType || null, type: p.WorkoutType || null, from: 'export',
    sport: TYPES[(p.WorkoutType ?? '').toLowerCase()] ?? null, description, plannedSeconds,
    plannedKm: number(p.PlannedDistanceInMeters) ? number(p.PlannedDistanceInMeters) / 1000 : null,
    recorded, recordedSeconds: recorded && number(p.TimeTotalInHours) ? Math.round(number(p.TimeTotalInHours) * 3600) : null,
    // Planned: with a time, distance, description or coach comment, or not done (an appointment). Else only recorded on the watch.
    planned: Boolean(plannedSeconds || number(p.PlannedDistanceInMeters) || description || coach.length || !recorded),
    training: !NOT_TRAINING.test(p.WorkoutType ?? ''),
    coachComments: coach, athleteComments: comments(p.AthleteComments),
    feeling: number(p.Feeling), rpe: number(p.Rpe),
  };
}

// ---- together

// What TrainingPeaks has on these days. The feed where it reaches, the export for the rest.
// Gone from the feed while its day is still in it: removed in TrainingPeaks.
export async function trainingPeaksBetween(from, to) {
  const [feed, now, exported] = await Promise.all([
    db.query(`SELECT key, day::text AS day, payload FROM "RawRecords" WHERE source = 'trainingpeaks' AND kind = 'tp_event' AND status = 'ok' AND day BETWEEN $1 AND $2 ORDER BY day, key`, [from, to]),
    db.queryOne(`SELECT payload FROM "RawRecords" WHERE source = 'trainingpeaks' AND kind = 'tp_calendar' AND key = 'current' AND status = 'ok'`),
    db.query(`SELECT key, payload FROM "RawRecords" WHERE source = 'trainingpeaks' AND kind = 'tp_workout' AND status = 'ok' AND day BETWEEN $1 AND $2 ORDER BY day, key`, [from, to]),
  ]);
  const current = new Set(now?.payload.uids ?? []), window = now?.payload;
  const fromFeedRows = feed.rows.filter((r) => current.has(r.key) || !window?.from || r.day < window.from).map((r) => fromFeed(r.key, r.day, r.payload));
  const covered = (day) => window?.from && day >= window.from && day <= window.to;
  return [...fromFeedRows, ...exported.rows.map((r) => fromExport(r.key, r.payload)).filter((t) => !covered(t.day))];
}

// The first day AI Coach kept Garmin's calendar. Before it, Garmin kept only some of the plan.
export async function garminPlanFrom() {
  const row = await db.queryOne(`SELECT min("changedAt" AT TIME ZONE $1)::date::text AS day FROM "RawRecords" WHERE source = 'garmin' AND kind = 'scheduled_workouts' AND status = 'ok'`,
    [process.env.TZ || 'Europe/Amsterdam']);
  return row?.day ?? null;
}

// Planned workouts of TrainingPeaks for the days before planFrom, as matchPlan takes them.
export const historyPlan = (events, planFrom) => events
  .filter((t) => t.from === 'export' && t.planned && t.training && (!planFrom || t.day < planFrom))
  .map((t) => ({ id: `tp-${t.uid}`, workoutId: null, day: t.day, name: t.title, sport: t.sport ?? (t.type ?? 'other').toLowerCase(), seconds: t.plannedSeconds, trainingPeaks: about(t) }));

const about = (t) => ({ title: t.title, description: t.description,
  ...(t.coachComments?.length && { coachComments: t.coachComments }), ...(t.athleteComments?.length && { athleteComments: t.athleteComments }) });
const said = (t) => Boolean(t.description || t.coachComments?.length || t.athleteComments?.length);

// Lays TrainingPeaks over the plan: a matching planned workout gets the description and comments, an activity what you wrote
// about it there. What is only in TrainingPeaks is given apart; what came there from the watch alone is not, Garmin has it.
export function withTrainingPeaks(entries, events) {
  const used = new Set(entries.filter((e) => e.plannedId?.startsWith('tp-')).map((e) => e.plannedId.slice(3)));
  const out = entries.map((e) => {
    if (e.trainingPeaks || e.own) return e;
    if (e.plannedId) {
      const match = events.find((t) => !used.has(t.uid) && t.planned && (t.day === e.plannedDay || t.day === e.day) && alike(t.title, e.name));
      if (!match) return e;
      used.add(match.uid);
      return said(match) ? { ...e, trainingPeaks: about(match) } : e;
    }
    // An activity without a plan: what you wrote about it in TrainingPeaks, by day, sport and time.
    const seconds = e.activities?.reduce((n, a) => n + (a.seconds ?? 0), 0) ?? 0;
    const match = events.find((t) => !used.has(t.uid) && t.recorded && !t.planned && t.athleteComments?.length && t.day === e.day
      && (!t.sport || t.sport === e.sport) && (!t.recordedSeconds || Math.abs(t.recordedSeconds - seconds) <= Math.max(120, 0.1 * seconds)));
    if (!match) return e;
    used.add(match.uid);
    return { ...e, trainingPeaks: about(match) };
  });
  const apart = events.filter((t) => !used.has(t.uid) && t.planned)
    .map(({ uid, day, title, description, sport, coachComments }) => ({ uid, day, title, description, sport, ...(coachComments?.length && { coachComments }) }));
  return { entries: out, onlyInTrainingPeaks: apart };
}

// Stores an export. Returns what it held.
export async function importExport(text) {
  const records = exportRecords(text);
  if (records.length) {
    await db.query(`INSERT INTO "RawRecords" AS r (source, kind, key, day, status, payload, hash)
      SELECT 'trainingpeaks', x.kind, x.key, x.day, x.status, x.payload, x.hash
      FROM jsonb_to_recordset($1::jsonb) AS x(kind text, key text, day date, status text, payload jsonb, hash text)
      ON CONFLICT (source, kind, key) DO UPDATE SET payload = excluded.payload, hash = excluded.hash, day = excluded.day, status = 'ok',
        "changedAt" = CASE WHEN excluded.hash IS DISTINCT FROM r.hash THEN now() ELSE r."changedAt" END, "fetchedAt" = now()`, [JSON.stringify(records)]);
  }
  const events = records.map((r) => fromExport(r.key, r.payload));
  const days = records.map((r) => r.day).sort();
  return { rows: records.length, from: days[0] ?? null, to: days.at(-1) ?? null,
    planned: events.filter((t) => t.planned && t.training).length, comments: events.filter(said).length };
}
