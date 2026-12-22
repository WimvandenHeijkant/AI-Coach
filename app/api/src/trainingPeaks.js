// The TrainingPeaks calendar, from its feed: read only. It adds to Garmin's calendar what TrainingPeaks does not send there,
// and the description and coach comments of what it does send.
import * as db from './db/connection.js';

const words = (text) => (text ?? '').toLowerCase().replace(/^(bike|run|swim|strength|other|walk|brick|xc-ski|rowing|mtb|day off|note)\s*[:-]\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();
// The same workout: the names are alike, as TrainingPeaks gives its title to Garmin.
export const alike = (a, b) => { const x = words(a), y = words(b); return Boolean(x && y && (x === y || x.includes(y) || y.includes(x))); };

const SPORTS = [[/^(bike|mtb|cycl)/i, 'cycling'], [/^run/i, 'running'], [/^swim/i, 'swimming'], [/^strength/i, 'strength'], [/^walk/i, 'walking'], [/^day off|^rest/i, 'rest']];
export const sportOf = (title) => SPORTS.find(([re]) => re.test(title ?? ''))?.[1] ?? null;

// Events of the feed on these days. Gone from the feed while their day is still in it: removed in TrainingPeaks.
export async function trainingPeaksBetween(from, to) {
  const [{ rows }, now] = await Promise.all([
    db.query(`SELECT key, day::text AS day, payload FROM "RawRecords" WHERE source = 'trainingpeaks' AND kind = 'tp_event' AND status = 'ok' AND day BETWEEN $1 AND $2 ORDER BY day, key`, [from, to]),
    db.queryOne(`SELECT payload FROM "RawRecords" WHERE source = 'trainingpeaks' AND kind = 'tp_calendar' AND key = 'current' AND status = 'ok'`),
  ]);
  const current = new Set(now?.payload.uids ?? []), window = now?.payload;
  return rows.filter((r) => current.has(r.key) || !window?.from || r.day < window.from)
    .map((r) => ({ uid: r.key, day: r.payload.day ?? r.day, title: r.payload.title ?? null, description: r.payload.description?.trim() || null, sport: sportOf(r.payload.title) }));
}

// An activity that came to TrainingPeaks from the watch, without a plan: Garmin has it already.
export const recordedOnly = (t) => /^Actual Time:/m.test(t.description ?? '') && !/^Planned Time:/m.test(t.description ?? '');

// Lays the feed over the plan: a matching entry gets the description, the rest is given apart.
export function withTrainingPeaks(entries, events) {
  const used = new Set();
  const out = entries.map((e) => {
    if (!e.plannedId || e.own) return e;
    const match = events.find((t) => !used.has(t.uid) && (t.day === e.plannedDay || t.day === e.day) && alike(t.title, e.name));
    if (!match) return e;
    used.add(match.uid);
    return match.description ? { ...e, trainingPeaks: { title: match.title, description: match.description } } : e;
  });
  return { entries: out, onlyInTrainingPeaks: events.filter((t) => !used.has(t.uid) && !recordedOnly(t)) };
}
