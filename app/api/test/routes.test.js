import assert from 'node:assert/strict';
import test from 'node:test';
import { allEvents, blocksOf, clearStretches, eventOf, fitWorkout, roadOf, sections, turns } from '../src/maps/analyze.js';
import { matchTrack, readFeature } from '../src/maps/brouter.js';
import { trackOf } from '../src/maps/store.js';

// A straight line north from a made-up place, a point every 50 m.
const line = (km, from = 0) => Array.from({ length: Math.round(km * 20) + 1 }, (_, i) => ({ lat: 10 + (from + i * 50) / 111_000, lon: 20, ele: 0, d: from + i * 50 }));
const road = (from, to, tags) => ({ from, to, tags });
const PATH = { highway: 'cycleway', surface: 'asphalt' }, STREET = { highway: 'residential', maxspeed: '30' };

test('roads: kind, surface and in town', () => {
  assert.deepEqual([roadOf(PATH).kind, roadOf(PATH).paved, roadOf(PATH).builtUp], ['cycle path', true, false]);
  assert.equal(roadOf({ highway: 'path', bicycle: 'designated' }).kind, 'cycle path');
  assert.deepEqual([roadOf(STREET).kind, roadOf(STREET).builtUp], ['street', true]);
  assert.equal(roadOf({ highway: 'track' }).paved, false);
  assert.equal(roadOf({ highway: 'tertiary', surface: 'gravel' }).paved, false);
  assert.equal(roadOf(null), null);
  assert.deepEqual(['highway=traffic_signals', 'highway=give_way', 'barrier=bollard', 'barrier=kerb', 'highway=crossing', ''].map(eventOf), ['lights', 'giveWay', 'barrier', null, 'crossing', null]);
});

test('a sharp turn is found, a gentle bend is not', () => {
  const north = line(0.5), east = Array.from({ length: 10 }, (_, i) => ({ lat: north.at(-1).lat, lon: 20 + ((i + 1) * 50) / 109_000, d: 500 + (i + 1) * 50 }));
  assert.deepEqual(turns([...north, ...east]).map((t) => t.at), [500]);
  assert.deepEqual(turns(line(1)), []);
});

test('clear stretches end at stops and where the road is not known', () => {
  const segments = [road(0, 3000, PATH), road(3000, 3500, null), road(3500, 6000, PATH)];
  const events = allEvents(segments, [{ at: 1200, kind: 'lights' }, { at: 1220, kind: 'lights' }, { at: 4000, kind: 'calming' }], line(6));
  assert.equal(events.filter((e) => e.kind === 'lights').length, 1);   // one junction
  assert.deepEqual(clearStretches({ segments, events }, 1000), [{ from: 0, to: 1200 }, { from: 1200, to: 3000 }, { from: 3500, to: 6000 }]);
  assert.deepEqual(clearStretches({ segments, events }, 2000), [{ from: 3500, to: 6000 }]);
});

test('sections: short parts join their neighbour, and say what they are like', () => {
  const segments = [road(0, 2000, STREET), road(2000, 2200, PATH), road(2200, 8000, PATH)];
  const points = line(8).map((p) => ({ ...p, t: p.d / 8, heartRate: 140 }));
  const s = sections({ line: line(8), segments, events: [{ at: 500, kind: 'lights' }], points }, 1000);
  assert.deepEqual(s.map((x) => [x.fromKm, x.toKm, x.road, x.inTown]), [[0, 2, 'street', true], [2, 8, 'cycle path', false]]);
  assert.deepEqual(s[0].stops, { lights: 1 });
  assert.equal(s[1].longestClearKm, 6);
  assert.deepEqual(s[1].effort, { minutes: 12.5, speedKmh: 28.8, heartRate: 140 });
});

test('a workout on a route: intervals on the clear stretches', () => {
  const steps = [{ kind: 'warmup', seconds: 600 }, { repeat: 3, steps: [{ kind: 'interval', seconds: 300 }, { kind: 'recovery', seconds: 120 }] }, { kind: 'cooldown', seconds: 600 }];
  const blocks = blocksOf(steps);
  assert.deepEqual(blocks.map((b) => b.hard), [false, true, false, true, false, true, false, false]);
  assert.equal(blocksOf([{ kind: 'interval', seconds: 7200 }])[0].hard, false);   // a long ride, not an interval
  // 10 m/s easy, 12 m/s hard: warm-up 6 km, each interval 3.6 km
  const fit = fitWorkout(blocks, [{ from: 7000, to: 12000 }, { from: 14000, to: 30000 }], { easy: 10, hard: 12 }, 40000);
  assert.deepEqual(fit.parts.map((p) => [p.fromKm, p.toKm, p.fits, p.easyBeforeKm]), [[7, 10.6, true, 1], [14, 17.6, true, 2.2], [18.8, 22.4, true, null]]);
  assert.deepEqual([fit.fitting, fit.hardParts, fit.longEnough], [3, 3, true]);
  const none = fitWorkout(blocks, [], { easy: 10, hard: 12 }, 20000);
  assert.deepEqual([none.fitting, none.longEnough], [0, false]);
});

test('BRouter\'s answer read as a line with its roads', () => {
  const r = readFeature({
    geometry: { coordinates: [[20, 10, 1], [20, 10.009, 2], [20, 10.018, 3]] },
    properties: { messages: [['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags', 'Time', 'Energy'],
      ['20000000', '10009000', '2', '1000', '1000', '0', '0', '0', '0', 'highway=residential maxspeed=30', 'highway=traffic_signals', '0', '0'],
      ['20000000', '10018000', '3', '1000', '1000', '0', '0', '0', '0', 'highway=cycleway', '', '0', '0']] },
  });
  assert.ok(Math.abs(r.metres - 2002) < 2);
  assert.deepEqual(r.segments.map((s) => [Math.round(s.from), Math.round(s.to), s.tags.highway]), [[0, 1001, 'residential'], [1001, 2002, 'cycleway']]);
  assert.deepEqual(r.events.map((e) => [Math.round(e.at), e.kind]), [[1001, 'lights']]);
});

test('a track laid on the roads; a detour means the road is not known', async () => {
  const track = line(1.2).map(({ lat, lon, d }) => ({ lat, lon, d }));
  let n = 0;
  const route = async ([a, b]) => {
    n++;
    const metres = (b[0] - a[0]) * 111_000 * (n === 3 ? 2 : 1);   // the third part goes far round
    return { line: [{ lat: a[0], lon: a[1], d: 0 }, { lat: b[0], lon: b[1], d: metres }], segments: [{ from: 0, to: metres, tags: PATH }], events: [], metres };
  };
  const m = await matchTrack(track, { route });
  assert.equal(n, 4);
  assert.deepEqual(m.segments.map((s) => [Math.round(s.from), Math.round(s.to), Boolean(s.tags)]), [[0, 300, true], [300, 600, true], [600, 900, false], [900, 1200, true]]);
  assert.equal(m.known, 0.75);
});

test('the track of an activity: from the series, or else from its polyline', () => {
  const series = { metricDescriptors: [{ key: 'directLatitude', metricsIndex: 0 }, { key: 'directLongitude', metricsIndex: 1 }, { key: 'sumDistance', metricsIndex: 2 }, { key: 'sumDuration', metricsIndex: 3 }],
    activityDetailMetrics: [{ metrics: [10, 20, 0, 0] }, { metrics: [null, null, 5, 1] }, { metrics: [10.001, 20, 111, 20] }, { metrics: [10.001, 20, 111, 25] }] };
  assert.deepEqual(trackOf(series).map((p) => [p.d, p.t]), [[0, 0], [111, 20]]);
  const fromLine = trackOf(null, [{ lat: 10, lon: 20, time: 1000 }, { lat: 10.001, lon: 20, time: 21000 }]);
  assert.deepEqual(fromLine.map((p) => [Math.round(p.d), p.t]), [[0, 0], [111, 20]]);
});
