// Planned versus done. Garmin removes a planned workout from the calendar once
// it is done, so the plan has two halves: what is still on the calendar, and the
// workout attached to each activity. No database here, so it can be tested.

import { classify } from './classify.js';
import { execution } from './execution.js';
import { sportGroup } from './sports.js';
import { alike as sameName } from './trainingPeaks.js';

// The planned time of a workout from its steps, or null when a step has no set time.
// A repeat step says: do everything from step `durationValue` on, `targetValue` times in total.
export function plannedSeconds(steps) {
  if (!Array.isArray(steps) || !steps.length) return null;
  const at = [];   // [stepIndex, seconds so far before this step]
  let total = 0;
  for (const [i, step] of steps.entries()) {
    const index = step.stepIndex ?? i;
    at.push([index, total]);
    if (step.durationType === 'TIME') total += step.durationValue ?? 0;
    else if (step.durationType === 'REPEAT_UNTIL_STEPS_CMPLT') {
      const start = at.find(([n]) => n === step.durationValue);
      if (!start) return null;
      total += (total - start[1]) * Math.max((step.targetValue ?? 1) - 1, 0);
    } else if (!(step.durationType === 'OPEN' && i === steps.length - 1)) return null;
  }
  return total || null;
}

// calendar:   [{ id, workoutId, day, name, sport, seconds }] still on the Garmin calendar
// remembered: the same, for every planned workout ever seen there
// activities: [{ id, day, type, seconds, workoutId, and what classify needs, workout: { name, steps } | null, ... }]
// items:      [{ id, day, name, sport, seconds, training, note, coach? }] planned here and not on the calendar (yet); coach: status of a workout made for Garmin
// history:    [{ id, day, name, sport, seconds, trainingPeaks }] planned in TrainingPeaks, from its export, for days before Garmin's calendar was kept
// changes:    [{ plannedId, fromDay, day, outcome, note, replacedBy? }]
// syncedFrom: first day whose activities are in; before it nothing can be called missed
export function matchPlan({ calendar: onGarmin, remembered: seen, items = [], history = [], changes = [], activities: recorded, today, syncedFrom }) {
  const changeOf = new Map(changes.map((c) => [c.plannedId, c]));
  const change = (p) => {
    const c = changeOf.get(String(p.id));
    // Planned for another day by now in Garmin itself: that is newer than the change.
    if (!c || c.fromDay !== p.day) return { ...p, plannedDay: p.day };
    return { ...p, plannedDay: p.day, day: c.day ?? p.day, outcome: c.outcome, note: c.note ?? p.note, changed: true, replacedBy: c.replacedBy ?? null };
  };
  const calendar = onGarmin.map(change), remembered = seen.map(change), added = items.map((i) => change({ ...i, own: true }));
  // Garmin's own copy wins: the same workout from TrainingPeaks is left out.
  const garmin = [...calendar, ...remembered];
  const peaks = history.filter((h) => !garmin.some((g) => g.plannedDay === h.day && sameName(g.name, h.name))).map((h) => change({ ...h, peaks: true }));
  const about = (p) => ({ plannedId: p ? String(p.id) : null, note: p?.note ?? null, changed: p?.changed ?? false, own: p?.own ?? false,
    ...(p?.replacedBy && { replacedBy: p.replacedBy }), ...(p?.coach && { coachWorkout: p.coach }), ...(p?.trainingPeaks && { trainingPeaks: p.trainingPeaks }) });
  const activities = recorded.map((a) => ({ ...a, countsAs: classify(a) }));
  const isTraining = (a) => a.countsAs.as === 'training';
  const entries = [], used = new Set();
  const known = new Map([...remembered, ...calendar].map((p) => [String(p.workoutId), p]));
  const onCalendar = new Set(calendar.map((p) => String(p.id)));
  const strip = ({ workout: _w, laps: _laps, workoutId: _i, label: _l, labelBy: _b, aboveZone1Seconds: _z, ...a }) => ({ ...a, sport: sportGroup(a.type) });

  // 1. Activities recorded from a workout. Two recordings of one workout on one day belong together.
  const linked = new Map();
  for (const a of activities) {
    if (a.workoutId == null || !isTraining(a)) continue;
    used.add(a.id);
    const key = `${a.workoutId} ${a.day}`;
    if (linked.has(key)) { linked.get(key).activities.push(strip(a)); continue; }
    const plan = known.get(String(a.workoutId));
    linked.set(key, {
      status: 'done', day: a.day, plannedDay: plan?.plannedDay ?? null, ...about(plan),
      name: plan?.name ?? a.workout?.name ?? a.name, sport: sportGroup(plan?.sport ?? a.type),
      plannedSeconds: plan?.seconds ?? plannedSeconds(a.workout?.steps), activities: [strip(a)], work: execution(a.workout?.steps, a.laps)?.work ?? null,
    });
  }
  entries.push(...linked.values());
  const done = new Set(activities.filter(isTraining).map((a) => a.workoutId).filter((id) => id != null).map(String));

  // 2. Other planned workouts: done if there was training in the same sport that day.
  const rest = [...calendar, ...added, ...peaks, ...remembered.filter((p) => !onCalendar.has(String(p.id)))];
  for (const p of rest) {
    if (p.training === false) {
      entries.push({ status: p.outcome === 'skipped' ? 'skipped' : 'other', day: p.day, plannedDay: p.plannedDay, name: p.name, sport: p.sport, plannedSeconds: p.seconds ?? null, activities: [], ...about(p) });
      continue;
    }
    if (done.has(String(p.workoutId))) continue;
    const sport = sportGroup(p.sport);
    const match = p.day <= today && p.outcome !== 'skipped' && activities
      .filter((a) => !used.has(a.id) && isTraining(a) && a.day === p.day && sportGroup(a.type) === sport)
      .sort((a, b) => Math.abs(a.seconds - (p.seconds ?? 0)) - Math.abs(b.seconds - (p.seconds ?? 0)))[0];
    // Gone from the calendar without an activity: moved or cancelled, so no longer planned.
    if (!match && !p.own && !p.peaks && p.outcome !== 'done' && !onCalendar.has(String(p.id))) continue;
    if (match) used.add(match.id);
    const open = p.day >= today ? 'planned' : syncedFrom && p.day >= syncedFrom ? 'missed' : 'unknown';
    entries.push({ ...about(p), status: match ? 'done' : p.outcome ?? open, day: p.day, plannedDay: p.plannedDay, name: p.name, sport,
      plannedSeconds: p.seconds ?? null, activities: match ? [strip(match)] : [] });
  }

  // 3. Everything else was not planned: extra training, or movement.
  for (const a of activities) {
    if (!used.has(a.id)) {
      entries.push({ status: isTraining(a) ? 'extra' : 'movement', day: a.day, plannedDay: null, name: a.name, sport: sportGroup(a.type),
        plannedSeconds: null, activities: [strip(a)] });
    }
  }
  // How much of the planned time was done: 0.5 is half, above 1 is more than asked.
  for (const e of entries) {
    const seconds = e.activities.reduce((n, a) => n + (a.seconds ?? 0), 0);
    e.share = e.status === 'done' && e.plannedSeconds > 0 && seconds > 0 ? seconds / e.plannedSeconds : null;
  }
  const time = (e) => e.activities[0]?.startTime ?? `${e.day} 99`;
  return entries.sort((a, b) => a.day.localeCompare(b.day) || time(a).localeCompare(time(b)));
}

// How much speed per heartbeat drops from the first to the second half of a run, in percent.
// Null for a run that was not steady: slowing down or walking would look like drift.
export function decoupling(series) {
  const index = Object.fromEntries((series?.metricDescriptors ?? []).map((d) => [d.key, d.metricsIndex]));
  const [t, hr, v] = ['sumDuration', 'directHeartRate', 'directSpeed'].map((k) => index[k]);
  if (t == null || hr == null || v == null) return null;
  const points = (series.activityDetailMetrics ?? []).map((p) => p.metrics)
    .filter((m) => m[t] != null && m[hr] > 0 && m[v] != null);
  if (points.length < 20) return null;
  const middle = (points[0][t] + points.at(-1)[t]) / 2;
  const mean = (part, k) => part.reduce((n, m) => n + m[k], 0) / part.length;
  const halves = [points.filter((m) => m[t] < middle), points.filter((m) => m[t] >= middle)];
  if (halves.some((half) => !half.length)) return null;
  const speed = halves.map((half) => mean(half, v));
  if (!(Math.abs(speed[1] / speed[0] - 1) <= 0.1)) return null;
  const [first, second] = halves.map((half, i) => speed[i] / mean(half, hr));
  return (first / second - 1) * 100;
}
