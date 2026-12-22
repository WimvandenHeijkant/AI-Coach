import assert from 'node:assert/strict';
import test from 'node:test';
import { matchPlan } from '../src/planning.js';
import { alike, comments, exportRecords, fromExport, fromFeed, historyPlan, parseCsv, withTrainingPeaks } from '../src/trainingPeaks.js';

const feed = (uid, day, title, description) => fromFeed(uid, day, { title, description, day });

test('a workout in Garmin gets its description from TrainingPeaks', () => {
  assert.ok(alike('Bike: Commute - AB fietsen', 'Commute - AB fietsen'));
  const { entries, onlyInTrainingPeaks } = withTrainingPeaks(
    [{ plannedId: '1', day: '2026-12-21', plannedDay: '2026-12-21', name: 'Commute - AB fietsen', activities: [] }],
    [feed('a', '2026-12-21', 'Bike: Commute - AB fietsen', 'Workout type: Bike\nKern: HF zone 2\nPlanned Time: 1:20\nActual Time: 1:01\nActual Distance: 29.77 km'),
      feed('b', '2026-12-21', 'Other: Yoga', 'Workout type: Other\nPlanned Time: 0:15')],
  );
  assert.deepEqual(entries[0].trainingPeaks, { title: 'Bike: Commute - AB fietsen', description: 'Kern: HF zone 2' });
  assert.deepEqual(onlyInTrainingPeaks.map((t) => t.uid), ['b']);
});

test('what came from the watch without a plan is not shown again', () => {
  const { onlyInTrainingPeaks } = withTrainingPeaks([], [
    feed('done', '2026-12-18', 'Bike: Cycling', 'Workout type: Bike\nActual Time: 0:18\nActual Distance: 5.15 km'),
    feed('trip', '2026-12-24', 'Custom: Trip', 'Workout type: Custom'),
    feed('plan', '2026-12-19', 'Strength: Core', 'Workout type: Strength\nPlanned Time: 0:12\nActual Time: 0:12'),
  ]);
  assert.deepEqual(onlyInTrainingPeaks.map((t) => t.uid), ['trip', 'plan']);
});

const CSV = `"Title","WorkoutType","WorkoutDescription","PlannedDuration","PlannedDistanceInMeters","WorkoutDay","CoachComments","DistanceInMeters","AthleteComments","TimeTotalInHours","Rpe","Feeling"
"Running","Run","","","","2022-08-28","","4347.1"," *28/08/2022 Sam Runner: battery empty, ran 15 more minutes*","0.4647","2","5"
"FTP test","Run","Run 20 min as hard and as even as you can.","0.6833","","2022-08-29","","7289.3"," *29/08/2022 Sam Runner: hard at the end, ""happy""*","0.7007","8","3"
"Tabata","Run","","0.7","","2022-10-22","","","","","",""
"Daddy Day","Day Off","","","","2022-10-12","","","","","",""
"Tabata","Run","","0.7","","2022-10-22","","","","","",""
`;

test('the export is read as it is, with the names left out of the comments', () => {
  const rows = parseCsv(CSV);
  assert.equal(rows.length, 5);
  assert.equal(rows[1].AthleteComments, ' *29/08/2022 Sam Runner: hard at the end, "happy"*');
  assert.deepEqual(comments(rows[1].AthleteComments), [{ day: '2022-08-29', text: 'hard at the end, "happy"' }]);
  assert.deepEqual(comments(' *01/10/2022 A: one* *02/10/2022 B C: two*'), [{ day: '2022-10-01', text: 'one' }, { day: '2022-10-02', text: 'two' }]);
  const records = exportRecords(CSV);
  assert.equal(new Set(records.map((r) => r.key)).size, 5);   // the same workout twice on a day stays twice
  assert.deepEqual(exportRecords(CSV).map((r) => r.key), records.map((r) => r.key));   // and gets the same keys again
  assert.throws(() => exportRecords('"a","b"\n"1","2"\n'), /not a Workout Summary export/);
  const [ran, ftp, tabata, off] = records.map((r) => fromExport(r.key, r.payload));
  assert.equal(ran.planned, false);   // only recorded on the watch
  assert.deepEqual([ftp.planned, ftp.plannedSeconds, ftp.recorded, ftp.sport], [true, 2460, true, 'running']);
  assert.deepEqual([tabata.planned, tabata.recorded], [true, false]);
  assert.deepEqual([off.planned, off.training], [true, false]);
});

test('before the Garmin calendar was kept, the export is the plan', () => {
  const events = exportRecords(CSV).map((r) => fromExport(r.key, r.payload));
  const history = historyPlan(events, '2026-12-19');
  assert.deepEqual(history.map((h) => h.name), ['FTP test', 'Tabata', 'Tabata']);
  const run = (day, minutes) => ({ id: day, day, type: 'running', seconds: minutes * 60, name: 'Running', workoutId: null, aboveZone1Seconds: minutes * 60 });
  const entries = matchPlan({ calendar: [], remembered: [], history, activities: [run('2022-08-28', 28), run('2022-08-29', 42)], today: '2026-12-22', syncedFrom: '2022-01-01' });
  const plan = entries.filter((e) => e.plannedId);
  assert.deepEqual(plan.map((e) => [e.day, e.name, e.status]), [['2022-08-29', 'FTP test', 'done'], ['2022-10-22', 'Tabata', 'missed'], ['2022-10-22', 'Tabata', 'missed']]);
  assert.equal(plan[0].trainingPeaks.description, 'Run 20 min as hard and as even as you can.');
  // what you wrote about a run without a plan comes with it
  const { entries: shown, onlyInTrainingPeaks } = withTrainingPeaks(entries, events);
  assert.deepEqual(shown.find((e) => e.day === '2022-08-28').trainingPeaks.athleteComments, [{ day: '2022-08-28', text: 'battery empty, ran 15 more minutes' }]);
  assert.deepEqual(onlyInTrainingPeaks.map((t) => t.title), ['Daddy Day']);
  // Garmin's own copy wins
  const garmin = matchPlan({ remembered: [], calendar: [{ id: 9, workoutId: 9, day: '2022-08-29', name: 'FTP test', sport: 'running', seconds: 2460 }], history,
    activities: [], today: '2026-12-22', syncedFrom: '2022-01-01' });
  assert.deepEqual(garmin.filter((e) => e.day === '2022-08-29').map((e) => e.plannedId), ['9']);
});
