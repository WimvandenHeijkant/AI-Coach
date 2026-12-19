import assert from 'node:assert/strict';
import test from 'node:test';
import { classify } from '../src/classify.js';
import { decoupling, matchPlan, plannedSeconds } from '../src/planning.js';
import { sportGroup } from '../src/sports.js';

const plan = (id, day, more) => ({ id, workoutId: id * 10, day, name: `Plan ${id}`, sport: 'running', seconds: 3600, ...more });
const act = (id, day, more) => ({ id: String(id), day, name: `Run ${id}`, type: 'running', seconds: 3500, workoutId: null, workout: null, startTime: `${day} 08:00:00`, ...more });
const match = (o) => matchPlan({ calendar: [], remembered: [], activities: [], today: '2026-12-19', syncedFrom: '2026-01-01', ...o });

test('planned time includes repeats and an open last step', () => {
  const T = (stepIndex, durationValue) => ({ stepIndex, durationType: 'TIME', durationValue });
  const steps = [T(0, 600), T(1, 1500), T(2, 40), T(3, 40),
    { stepIndex: 4, durationType: 'REPEAT_UNTIL_STEPS_CMPLT', durationValue: 2, targetValue: 10 }, T(5, 600), { stepIndex: 6, durationType: 'OPEN' }];
  assert.equal(plannedSeconds(steps), 600 + 1500 + 800 + 600);
  assert.equal(plannedSeconds([{ durationType: 'DISTANCE', durationValue: 1000 }]), null);
  assert.equal(plannedSeconds(undefined), null);
});

test('a workout that left the calendar is still planned and done', () => {
  const [e] = match({ activities: [act(1, '2026-12-16', { workoutId: 99, workout: { name: 'Long', steps: [{ durationType: 'TIME', durationValue: 4200 }] } })] });
  assert.deepEqual([e.status, e.name, e.plannedSeconds, e.plannedDay], ['done', 'Long', 4200, null]);
});

test('done on another day: one entry, on the day it was done', () => {
  const p = plan(1, '2026-12-15');
  for (const source of [{ calendar: [p] }, { remembered: [p] }]) {
    const entries = match({ ...source, activities: [act(1, '2026-12-16', { workoutId: 10 })] });
    assert.deepEqual(entries.map((e) => [e.status, e.day, e.plannedDay]), [['done', '2026-12-16', '2026-12-15']]);
  }
});

test('two recordings of one workout are one session', () => {
  const entries = match({ activities: [act(1, '2026-12-16', { workoutId: 5 }), act(2, '2026-12-16', { workoutId: 5 })] });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].activities.length, 2);
});

test('same sport on the same day counts once', () => {
  const entries = match({ calendar: [plan(1, '2026-12-15'), plan(2, '2026-12-15')], activities: [act(1, '2026-12-15')] });
  assert.deepEqual(entries.map((e) => e.status).sort(), ['done', 'missed']);
  assert.equal(match({ calendar: [plan(1, '2026-12-15', { sport: 'cycling' })], activities: [act(1, '2026-12-15')] }).filter((e) => e.status === 'extra').length, 1);
});

test('missed, planned and unknown', () => {
  const entries = match({ syncedFrom: '2026-12-01', calendar: [plan(1, '2026-11-30'), plan(2, '2026-12-18'), plan(3, '2026-12-19'), plan(4, '2026-12-21')] });
  assert.deepEqual(entries.map((e) => e.status), ['unknown', 'missed', 'planned', 'planned']);
});

test('cancelled workouts are dropped, done ones without a link are kept', () => {
  const remembered = [plan(1, '2026-12-15'), plan(2, '2026-12-16'), plan(3, '2026-12-25')];
  assert.deepEqual(match({ remembered, activities: [act(1, '2026-12-16')] }).map((e) => [e.name, e.status]), [['Plan 2', 'done']]);
});

test('training or movement', () => {
  const c = (type, min, heartRate, above, load, more) => { const r = classify({ type, seconds: min * 60, heartRate, aboveZone1Seconds: above * 60, load, ...more }); return `${r.as}${r.sure ? '' : '?'}`; };
  assert.equal(c('cycling', 18, 116, 1, 26), 'movement');
  assert.equal(c('cycling', 19, 105, 0, 10), 'movement');
  assert.equal(c('cycling', 52, 113, 2, 28), 'movement?');
  assert.equal(c('hiking', 41, 105, 0, 12), 'movement');
  assert.equal(c('road_biking', 84, 138, 76, 151), 'training');
  assert.equal(c('road_biking', 56, 115, 4, 37), 'training?');
  assert.equal(c('e_bike_fitness', 66, 114, 2, 28, { workoutId: '5' }), 'training');
  assert.equal(c('indoor_cycling', 30, 110, 0, 10), 'training');
  assert.equal(c('yoga', 13, 75, 0, 0), 'training');
  assert.equal(c('running', 44, 137, 20, 78), 'training');
  assert.equal(c('running', 2, 148, 1, 13), 'movement?');
  assert.equal(c('road_biking', 16, null, 0, 8), 'movement?');
  assert.equal(c('cycling', 18, 116, 1, 26, { label: 'training', labelBy: 'You' }), 'training');
});

test('movement is apart and does not tick off a planned workout', () => {
  const ride = act(1, '2026-12-15', { type: 'cycling', seconds: 1100, heartRate: 110, load: 12, aboveZone1Seconds: 0 });
  const calendar = [plan(1, '2026-12-15', { sport: 'cycling' })];
  assert.deepEqual(match({ calendar, activities: [ride] }).map((e) => e.status).sort(), ['missed', 'movement']);
  assert.deepEqual(match({ calendar, activities: [{ ...ride, label: 'training', labelBy: 'You' }] }).map((e) => e.status), ['done']);
  assert.deepEqual(match({ activities: [{ ...ride, workoutId: 9, label: 'movement', labelBy: 'You' }] }).map((e) => e.status), ['movement']);
});

test('sports are grouped', () => {
  assert.deepEqual(['road_biking', 'e_bike_fitness', 'trail_running', 'hiking', 'yoga', null].map(sportGroup),
    ['cycling', 'cycling', 'running', 'walking', 'yoga', 'other']);
});

test('decoupling', () => {
  const series = { metricDescriptors: ['sumDuration', 'directHeartRate', 'directSpeed'].map((key, metricsIndex) => ({ key, metricsIndex })),
    activityDetailMetrics: Array.from({ length: 40 }, (_, i) => ({ metrics: [i * 60, i < 20 ? 140 : 147, 2.5] })) };
  assert.ok(Math.abs(decoupling(series) - 5) < 0.01);
  assert.equal(decoupling({}), null);
  series.activityDetailMetrics.slice(20).forEach((p) => { p.metrics[2] = 1.8; });
  assert.equal(decoupling(series), null, 'a run that slows down says nothing');
});

test('changes to the plan', () => {
  const calendar = [plan(1, '2026-12-18'), plan(2, '2026-12-18', { sport: 'cycling' }), plan(3, '2026-12-17', { sport: 'yoga' }), plan(4, '2026-12-21')];
  const changes = [{ plannedId: '1', fromDay: '2026-12-18', day: '2026-12-20', outcome: null, note: 'Geen tijd' },
    { plannedId: '2', fromDay: '2026-12-18', day: null, outcome: 'skipped', note: null }, { plannedId: '3', fromDay: '2026-12-17', day: null, outcome: 'done', note: null },
    { plannedId: '4', fromDay: '2026-12-22', day: '2026-12-23', outcome: null, note: null }];   // outdated: Garmin moved it itself
  const items = [{ id: 'own-1', day: '2026-12-16', name: 'Sauna', sport: 'sauna', seconds: null, training: false, note: null }];
  const entries = match({ calendar, changes, items, activities: [act(1, '2026-12-18', { type: 'cycling', seconds: 4000, heartRate: 140, load: 90, aboveZone1Seconds: 3000 })] });
  assert.deepEqual(entries.map((e) => [e.plannedId ?? null, e.status, e.day, e.plannedDay]), [['own-1', 'other', '2026-12-16', '2026-12-16'], ['3', 'done', '2026-12-17', '2026-12-17'],
    [null, 'extra', '2026-12-18', null], ['2', 'skipped', '2026-12-18', '2026-12-18'], ['1', 'planned', '2026-12-20', '2026-12-18'], ['4', 'planned', '2026-12-21', '2026-12-21']]);
  assert.equal(entries.at(-2).note, 'Geen tijd');
});

test('a moved workout is done on its new day', () => {
  const changes = [{ plannedId: '1', fromDay: '2026-12-16', day: '2026-12-18', outcome: null, note: null }];
  const entries = match({ calendar: [plan(1, '2026-12-16')], changes, activities: [act(1, '2026-12-18')] });
  assert.deepEqual(entries.map((e) => [e.status, e.day, e.plannedDay]), [['done', '2026-12-18', '2026-12-16']]);
});
