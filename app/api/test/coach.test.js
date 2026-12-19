import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plannedSteps, recordedSteps, timeline } from '../src/activity.js';
import { whatIsDue } from '../src/coach.js';
import { cleanText } from '../src/guide.js';
import { testFor, testResult } from '../src/labTests.js';
import { compareMeters, correctPower, wattsPerBeat, zoneSeconds } from '../src/power.js';
import { readForecast } from '../src/weather.js';

const series = (keys, rows) => ({ metricDescriptors: keys.map((key, metricsIndex) => ({ key, metricsIndex })), activityDetailMetrics: rows.map((metrics) => ({ metrics })) });

test('the morning message waits for both HRV and sleep score, but not for ever', () => {
  const none = { written: [], trained: [] };
  assert.deepEqual(whatIsDue({ ...none, time: '07:00', night: { sleepScore: 80, hrv: null } }), []);
  assert.deepEqual(whatIsDue({ ...none, time: '07:00', night: { sleepScore: 80, hrv: 34 } }), [{ kind: 'morning', about: null }]);
  assert.deepEqual(whatIsDue({ ...none, time: '11:00', night: null }), [{ kind: 'morning', about: null }]);
  assert.deepEqual(whatIsDue({ ...none, time: '12:00', night: null, written: [{ kind: 'morning', about: null }] }), []);
});
test('a guide is plain text with the same line ends', () => {
  assert.equal(cleanText('\uFEFF# Doel\r\n\r\nFit\n'), '# Doel\n\nFit');
  assert.throws(() => cleanText('PK\0\0'), /plain text/);
});
test('only the latest activity gets a message, and only once', () => {
  const at = { time: '07:00', night: null, trained: [{ id: 'a' }, { id: 'b' }] };
  assert.deepEqual(whatIsDue({ ...at, written: [] }), [{ kind: 'after', about: 'b' }]);
  assert.deepEqual(whatIsDue({ ...at, written: [{ kind: 'after', about: 'b' }] }), []);
});
test('a power correction changes watts, not angles or heart rate', () => {
  assert.deepEqual(correctPower({ averagePower: 200, maxPowerTwentyMinutes: 300, leftPowerPhaseEnd: 202.5, averageHR: 140, trainingStressScore: 100, laps: [{ normalizedPower: 100 }] }, 0.9),
    { averagePower: 180, maxPowerTwentyMinutes: 270, leftPowerPhaseEnd: 202.5, averageHR: 140, trainingStressScore: 81, laps: [{ normalizedPower: 90 }] });
  const s = series(['sumDuration', 'directPower', 'directHeartRate'], [[0, 100, 120], [10, null, 121], [20, 200, 122]]);
  assert.deepEqual(correctPower(s, 0.9).activityDetailMetrics.map((m) => m.metrics), [[0, 90, 120], [10, null, 121], [20, 180, 122]]);
  assert.equal(correctPower(s, 1), s);
});
test('seconds per zone come from the measurements', () => {
  assert.deepEqual(zoneSeconds(series(['sumDuration', 'directHeartRate'], [[0, 100], [10, 110], [20, 130], [35, 150], [40, null]]), 'directHeartRate', [105, 125, 140]), [10, 10, 15]);
});
test('two meters are compared on rides close in time, and agree after a correction', () => {
  const rides = (serial, n, value, month, indoor = false) => Array.from({ length: n }, (_, i) => ({ serial, value, indoor, day: `2026-${month}-${10 + i}` }));
  // b reads 10% high; its rides of another season, in better form, do not count
  const list = [...rides('a', 8, 2, '07'), ...rides('b', 6, 2.2, '07'), ...rides('b', 15, 3, '01'), ...rides('c', 9, 1.8, '07', true), ...rides('d', 3, 3, '07')], found = compareMeters(list);
  assert.deepEqual(found.b, { with: 'a', rides: 6, percent: -9, clear: true });
  assert.equal(found.a.percent, 10);
  assert.deepEqual(Object.keys(found).sort(), ['a', 'b']);
  const after = compareMeters(list, { b: -9 });
  assert.equal(after.a.clear || after.b.clear, false);
  const ride = series(['sumDuration', 'directPower', 'directHeartRate'], Array.from({ length: 200 }, (_, i) => [i * 15, 180, 140]));
  assert.equal(wattsPerBeat(ride), 2);
});
test('the timeline has equal stretches of time', () => {
  const rows = timeline(series(['sumDuration', 'directHeartRate', 'sumDistance', 'directLatitude', 'directLongitude'], Array.from({ length: 100 }, (_, i) => [i * 10, 100 + i, i * 30, 52, 5])), 10);
  assert.equal(rows.length, 10);
  assert.deepEqual(rows.map((r) => r.t).slice(0, 3), [0, 99, 198]);
  assert.deepEqual(rows[0].at, [52, 5]);
  assert.equal(rows[0].power, null);
  assert.deepEqual(timeline(null), []);
});
test('workout steps read the same before and after', () => {
  const key = (k) => ({ endCondition: { conditionTypeKey: k } });
  const ahead = plannedSteps([{ numberOfIterations: 3, workoutSteps: [{ ...key('time'), endConditionValue: 60, targetType: { workoutTargetTypeKey: 'heart.rate.zone' }, targetValueOne: 150, targetValueTwo: 140 }] }, key('lap.button')]);
  assert.equal(ahead[0].repeat, 3);
  assert.deepEqual(ahead[0].steps[0].heartRate, [140, 150]);
  assert.equal(ahead[1].seconds, null);
  const done = recordedSteps([{ stepIndex: 0, durationType: 'TIME', durationValue: 600 }, { stepIndex: 1, durationType: 'TIME', durationValue: 60, targetType: 'POWER_3S', targetValueLow: 200, targetValueHigh: 220 },
    { stepIndex: 2, durationType: 'TIME', durationValue: 30 }, { stepIndex: 3, durationType: 'REPEAT_UNTIL_STEPS_CMPLT', durationValue: 1, targetValue: 4 }]);
  assert.equal(done.length, 2);
  assert.equal(done[1].repeat, 4);
  assert.deepEqual(done[1].steps.map((s) => s.seconds), [60, 30]);
  assert.deepEqual(done[1].steps[0].watts, [200, 220]);
});
test('the test that held on a day is the latest one until then, of that sport', () => {
  const tests = [{ sport: 'running', day: '2026-09-01' }, { sport: 'cycling', day: '2026-08-01' }, { sport: 'running', day: '2026-03-01' }];
  assert.equal(testFor(tests, 'running', '2026-08-30').day, '2026-03-01');
  assert.equal(testFor(tests, 'running', '2026-01-30'), null);
  assert.equal(testResult.safeParse({ title: 'x' }).success, false);
});
test('the forecast starts now and skips the night', () => {
  const time = Array.from({ length: 48 }, (_, i) => `2026-12-${19 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`), fill = (v) => time.map(() => v);
  const w = readForecast({ daily: { time: ['2026-12-19'], sunrise: ['2026-12-19T08:45'], sunset: ['2026-12-19T16:30'] },
    hourly: { time, temperature_2m: fill(8), apparent_temperature: fill(5), precipitation_probability: fill(10), precipitation: fill(0), wind_speed_10m: fill(20), weather_code: fill(61) } }, '2026-12-19T15:20');
  assert.equal(w.hours[0].time, '2026-12-19T16:00');
  assert.equal(w.hours[0].sky, 'rain');
  assert.equal(w.hours.length, 4 + 9);
  assert.deepEqual(w.sun[0], { day: '2026-12-19', up: '08:45', down: '16:30' });
});
