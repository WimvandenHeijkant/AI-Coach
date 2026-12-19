import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byKind, hypnogram } from '../src/home.js';
import { effort, trainingStatus } from '../src/load.js';

test('the stages of a night start at zero and show local time', () => {
  const start = Date.UTC(2026, 11, 18, 20, 28), hour = 3600e3;
  const night = hypnogram({ dailySleepDTO: { sleepStartTimestampGMT: start, sleepEndTimestampGMT: start + hour, sleepStartTimestampLocal: start + hour, sleepEndTimestampLocal: start + 2 * hour },
    sleepLevels: [{ startGMT: '2026-12-18T20:28:00.0', endGMT: '2026-12-18T20:38:00.0', activityLevel: 1 }, { startGMT: '2026-12-18T20:38:00.0', endGMT: '2026-12-18T21:28:00.0', activityLevel: 0 }] });
  assert.deepEqual(night, { start: '21:28', end: '22:28', seconds: 3600, parts: [{ stage: 'light', from: 0, to: 600 }, { stage: 'deep', from: 600, to: 3600 }] });
  assert.equal(hypnogram({ dailySleepDTO: {} }), null);
  assert.equal(hypnogram(null), null);
});

test('activities are counted by kind', () => {
  assert.deepEqual(byKind([{ type: 'yoga', seconds: 60 }, { type: 'trail_running', km: 5, seconds: 100 }, { type: 'running', km: 2, seconds: 50 }]),
    [{ id: 'runs', count: 2, km: 7, seconds: 150 }, { id: 'workouts', count: 1, km: 0, seconds: 60 }]);
});

test('status and effort come out of Garmin’s messages', () => {
  assert.deepEqual(['MAINTAINING_2', 'NO_STATUS_AER_LOW_SHORT', 'UNPRODUCTIVE_AER_LOW_SHORT', 'PRODUCTIVE_BALANCED', null].map(trainingStatus), ['maintaining', 'no_status', 'unproductive', 'productive', null]);
  assert.deepEqual(['tempo', 'recovery', 'speed', 'unknown', null].map(effort), ['highAerobic', 'lowAerobic', 'anaerobic', 'unknown', 'unknown']);
});
