import assert from 'node:assert/strict';
import test from 'node:test';
import { newWorkoutShape, toGarmin, workoutSeconds } from '../src/coachWorkouts.js';
import { matchPlan } from '../src/planning.js';

const run = {
  sport: 'running', name: 'Intervals instead of the ride', description: 'Threshold',
  steps: [
    { kind: 'warmup', minutes: 15, target: { type: 'heartRate', low: 120, high: 140 } },
    { repeat: 5, steps: [{ kind: 'interval', minutes: 4, target: { type: 'pace', slowest: '4:50', fastest: '4:40' } }, { kind: 'recovery', minutes: 2 }] },
    { kind: 'cooldown', km: 1.5 },
  ],
};

test('a workout in Garmin\'s format: steps, repeats and targets', () => {
  const g = toGarmin(run);
  assert.equal(g.workoutName, 'AI Coach: Intervals instead of the ride');
  assert.equal(g.sportType.sportTypeKey, 'running');
  const [warmup, group, cooldown] = g.workoutSegments[0].workoutSteps;
  assert.deepEqual([warmup.stepOrder, group.stepOrder, group.workoutSteps.map((s) => s.stepOrder), cooldown.stepOrder], [1, 2, [3, 4], 5]);
  assert.deepEqual([warmup.endConditionValue, warmup.targetType.workoutTargetTypeKey, warmup.targetValueOne, warmup.targetValueTwo], [900, 'heart.rate.zone', 120, 140]);
  assert.deepEqual([group.type, group.numberOfIterations, group.endCondition.conditionTypeKey], ['RepeatGroupDTO', 5, 'iterations']);
  const interval = group.workoutSteps[0];
  // metres per second, slowest first: 4:50 per km is 3.448 m/s
  assert.deepEqual([interval.targetType.workoutTargetTypeKey, interval.targetValueOne, interval.targetValueTwo], ['pace.zone', 3.448, 3.571]);
  assert.equal(group.workoutSteps[1].targetType.workoutTargetTypeKey, 'no.target');
  assert.deepEqual([cooldown.endCondition.conditionTypeKey, cooldown.endConditionValue], ['distance', 1500]);
  assert.equal(g.estimatedDurationInSecs, undefined);   // a step by distance: no planned time
});

test('planned time counts repeats', () => {
  assert.equal(workoutSeconds([{ kind: 'warmup', minutes: 10 }, { repeat: 3, steps: [{ kind: 'interval', minutes: 5 }, { kind: 'rest', minutes: 1 }] }]), 600 + 3 * 360);
  assert.equal(workoutSeconds([{ kind: 'interval' }]), null);
});

test('input that Garmin cannot take is refused', () => {
  const bad = (steps, more) => !newWorkoutShape.safeParse({ day: '2026-12-22', sport: 'running', name: 'x', steps, ...more }).success;
  assert.ok(bad([{ kind: 'interval', minutes: 5, target: { type: 'pace', slowest: '5.30', fastest: '5:00' } }]));
  assert.ok(bad([{ kind: 'interval', minutes: 5, target: { type: 'heartRate', low: 30, high: 140 } }]));
  assert.ok(bad([{ repeat: 3, steps: [{ repeat: 2, steps: [] }] }]), 'no repeat in a repeat');
  assert.ok(bad([{ kind: 'interval', minutes: 5, extra: 1 }]));
  assert.ok(bad([{ kind: 'interval' }], { sport: 'swimming' }));
  assert.ok(!bad([{ kind: 'interval', minutes: 5 }]));
});

test('a replaced workout is skipped, with what replaced it; ours on its way shows', () => {
  const entries = matchPlan({
    calendar: [{ id: '7', workoutId: '70', day: '2026-12-22', name: 'Tempo ride', sport: 'cycling', seconds: 3600 }],
    remembered: [], activities: [], today: '2026-12-22', syncedFrom: '2026-01-01',
    items: [{ id: 'coach-1', day: '2026-12-22', name: 'AI Coach: Run', sport: 'running', seconds: 2700, training: true, note: null, coach: 'waiting' }],
    changes: [{ plannedId: '7', fromDay: '2026-12-22', day: null, outcome: 'skipped', note: 'Replaced by AI Coach: Run', replacedBy: 'AI Coach: Run' }],
  });
  const byName = Object.fromEntries(entries.map((e) => [e.name, e]));
  assert.deepEqual([byName['Tempo ride'].status, byName['Tempo ride'].replacedBy], ['skipped', 'AI Coach: Run']);
  assert.deepEqual([byName['AI Coach: Run'].status, byName['AI Coach: Run'].coachWorkout, byName['AI Coach: Run'].plannedId], ['planned', 'waiting', 'coach-1']);
});
