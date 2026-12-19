import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execution, expandSteps } from '../src/execution.js';
import { matchPlan } from '../src/planning.js';

const step = (stepIndex, intensity, durationValue, low, high, targetType = 'POWER_3S') => ({ stepIndex, intensity, durationType: 'TIME', durationValue, targetType, targetValueLow: low, targetValueHigh: high });
const steps = [step(0, 'WARMUP', 600, 100, 120), step(1, 'ACTIVE', 60, 250, 270), step(2, 'REST', 60, 100, 120), { stepIndex: 3, durationType: 'REPEAT_UNTIL_STEPS_CMPLT', durationValue: 1, targetValue: 5 }, { stepIndex: 4, intensity: 'COOLDOWN', durationType: 'OPEN' }];
const lap = (n, seconds, power) => ({ step: n, seconds, power });

test('repeats are written out', () => assert.deepEqual(expandSteps(steps).map((s) => s.index), [0, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 4]));
test('every interval gets its verdict', () => {
  const { rows, work } = execution(steps, [lap(0, 400, 110), lap(0, 200, 110), lap(1, 60, 260), lap(2, 60, 110), lap(1, 60, 290), lap(2, 60, 110), lap(1, 60, 230), lap(2, 60, 110), lap(1, 30, 260), lap(4, 50, 90)]);
  assert.equal(rows[0].didSeconds, 600);   // two automatic laps in one step
  assert.deepEqual(rows.filter((r) => r.kind === 'active').map((r) => r.verdict), ['on_target', 'hard', 'easy', 'short', 'missing']);
  assert.deepEqual(work, { planned: 5, missing: 1, short: 1, easy: 1, hard: 1, good: 1 });
});
test('short steps are not judged on heart rate, and laps without a step say nothing', () => {
  assert.equal(execution([step(0, 'ACTIVE', 60, 150, 160, 'HEART_RATE')], [{ step: 0, seconds: 60, heartRate: 120 }]).rows[0].verdict, 'done');
  assert.equal(execution(steps, [{ seconds: 600, power: 100 }]), null);
  assert.equal(execution(null, []), null);
});
test('a done session says how much of the planned time it was', () => {
  const plan = (seconds) => matchPlan({ calendar: [{ id: 1, workoutId: 1, day: '2026-12-16', name: 'Run', sport: 'running', seconds: 4800 }], remembered: [], today: '2026-12-19', syncedFrom: '2026-01-01',
    activities: seconds ? [{ id: 'a', day: '2026-12-16', type: 'running', seconds, startTime: '2026-12-16 08:00' }] : [] })[0];
  assert.equal(plan(2640).share, 0.55);
  assert.equal(plan(0).share, null);
});
