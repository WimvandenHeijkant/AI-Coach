import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axis, bounds, buckets, move, perBucket, zoom } from './period.js';

const T = '2026-12-19';   // a Saturday
test('periods and the ones before', () => {
  const p = { length: '4w', end: null };
  assert.deepEqual(bounds(p, T), { from: '2026-11-22', to: T });
  const back = move(p, -1, T);
  assert.deepEqual(bounds(back, T), { from: '2026-10-25', to: '2026-11-21' });
  assert.deepEqual(move(back, 1, T), p);
  assert.deepEqual(bounds({ length: '3m', end: null }, T), { from: '2026-09-21', to: T });
  assert.deepEqual(bounds(move({ length: '3m', end: null }, -1, T), T), { from: '2026-06-22', to: '2026-09-20' });
  assert.deepEqual(bounds({ length: '1y', end: null }, T), { from: '2026-01-01', to: T });
  assert.deepEqual(bounds(move({ length: '1y', end: null }, -1, T), T), { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(move(move({ length: '1y', end: null }, -1, T), 1, T), { length: '1y', end: null });
});
test('zooming keeps the end', () => {
  assert.deepEqual(zoom({ length: '1y', end: '2025-12-31' }, '1w', T), { length: '1w', end: '2025-12-31' });
  assert.deepEqual(zoom({ length: '1w', end: '2025-12-31' }, 'all', T), { length: 'all', end: null });
});
test('a selected month is the whole month, and the arrows go per month', () => {
  const september = buckets('2026-01-01', T, 'month')[8].zoom;
  assert.deepEqual(bounds(september, T), { from: '2026-09-01', to: '2026-09-30' });
  assert.deepEqual(bounds(move(september, -1, T), T), { from: '2026-08-01', to: '2026-08-31' });
  assert.deepEqual(bounds(move(september, 3, T), T), { from: '2026-12-01', to: T });
  assert.deepEqual(zoom(september, '1w', T), { length: '1w', end: '2026-09-30' });
});
test('buckets and averages', () => {
  const weeks = buckets('2026-09-21', T, 'week');
  assert.equal(weeks.length, 13);
  const [first, second] = perBucket(weeks, [{ day: '2026-09-21', v: 1 }, { day: '2026-09-27', v: 3 }, { day: '2026-12-19', v: 9 }], ['v']);
  assert.deepEqual([first.v, second.v], [2, null]);
  assert.equal(perBucket(weeks, [{ day: T, v: 9 }], ['v']).at(-1).v, 9);
  assert.equal(buckets('2024-01-01', T, 'month').length, 36);
  for (const from of ['2026-12-13', '2026-11-22', '2026-09-21', '2026-01-01', '2019-03-04']) assert.ok(axis(from, T).length <= 8 && axis(from, T).length >= 3, from);
});
