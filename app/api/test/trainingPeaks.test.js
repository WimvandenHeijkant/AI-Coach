import assert from 'node:assert/strict';
import test from 'node:test';
import { alike, withTrainingPeaks } from '../src/trainingPeaks.js';

const tp = (uid, day, title, description) => ({ uid, day, title, description, sport: null });

test('a workout in Garmin gets its description from TrainingPeaks', () => {
  assert.ok(alike('Bike: Commute heen - AB fietsen', 'Commute heen - AB fietsen'));
  const { entries, onlyInTrainingPeaks } = withTrainingPeaks(
    [{ plannedId: '1', day: '2026-12-21', plannedDay: '2026-12-21', name: 'Commute heen - AB fietsen' }],
    [tp('a', '2026-12-21', 'Bike: Commute heen - AB fietsen', 'Kern: HF zone 2\nPlanned Time: 1:20'), tp('b', '2026-12-21', 'Other: Yoga', 'Workout type: Other\nPlanned Time: 0:15')],
  );
  assert.equal(entries[0].trainingPeaks.title, 'Bike: Commute heen - AB fietsen');
  assert.deepEqual(onlyInTrainingPeaks.map((t) => t.uid), ['b']);
});

test('what came from the watch without a plan is not shown again', () => {
  const { onlyInTrainingPeaks } = withTrainingPeaks([], [
    tp('done', '2026-12-18', 'Bike: Cycling', 'Workout type: Bike\nActual Time: 0:18\nActual Distance: 5.15 km'),
    tp('trip', '2026-12-24', 'Custom: Reisdag', 'Workout type: Custom'),
    tp('plan', '2026-12-19', 'Strength: Daily Dozen', 'Workout type: Strength\nPlanned Time: 0:12\nActual Time: 0:12'),
  ]);
  assert.deepEqual(onlyInTrainingPeaks.map((t) => t.uid), ['trip', 'plan']);
});
