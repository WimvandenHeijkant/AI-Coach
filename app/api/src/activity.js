// One activity for its own page: summary, route, measurements over time, laps, zones and the planned steps.
import { classify } from './classify.js';
import * as db from './db/connection.js';
import { confirmedTests, testFor } from './labTests.js';
import { execution } from './execution.js';
import { correctPower, meterOf, zoneSeconds } from './power.js';
import { sportGroup } from './sports.js';
import { loadPlan } from './training.js';

const POINTS = 300;
const COLUMNS = { heartRate: 'directHeartRate', speed: 'directSpeed', elevation: 'directElevation', power: 'directPower' };
const CADENCE = ['directDoubleCadence', 'directBikeCadence', 'directSwimCadence'];

// Averages per equal stretch of time, so that a chart can have a row per stretch.
export function timeline(series, most = POINTS) {
  const at = Object.fromEntries((series?.metricDescriptors ?? []).map((d) => [d.key, d.metricsIndex]));
  const t = at.sumDuration, points = (series?.activityDetailMetrics ?? []).map((p) => p.metrics).filter((m) => m[t] != null);
  if (t == null || points.length < 2) return [];
  const columns = { ...COLUMNS, cadence: CADENCE.find((k) => at[k] != null && points.some((m) => m[at[k]] > 0)) };
  const total = points.at(-1)[t], n = Math.max(1, Math.min(most, Math.floor(points.length / 2))), width = total / n;
  const groups = Array.from({ length: n }, () => []);
  for (const m of points) groups[Math.min(n - 1, Math.floor(m[t] / width))].push(m);
  return groups.map((part, i) => {
    const row = { t: Math.round(i * width) };
    for (const [name, key] of Object.entries(columns)) {
      const values = part.map((m) => m[at[key]]).filter((v) => v != null);
      row[name] = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100 : null;
    }
    const middle = part[Math.floor(part.length / 2)], lat = middle?.[at.directLatitude], lon = middle?.[at.directLongitude];
    return { ...row, km: middle?.[at.sumDistance] == null ? null : Math.round(middle[at.sumDistance] / 10) / 100, at: lat != null && lon != null ? [lat, lon] : null };
  });
}

// The steps of a workout in one shape, whether still planned or attached to an activity.
const bounds = (a, b) => (a != null && b != null ? [Math.min(a, b), Math.max(a, b)] : null);
export function plannedSteps(list = []) {
  return list.map((s) => {
    if (Array.isArray(s.workoutSteps)) return { repeat: s.numberOfIterations ?? 1, steps: plannedSteps(s.workoutSteps) };
    const end = s.endCondition?.conditionTypeKey, target = s.targetType?.workoutTargetTypeKey ?? '', second = s.secondaryTargetType?.workoutTargetTypeKey ?? '';
    return { kind: s.stepType?.stepTypeKey ?? null, note: s.description ?? null, seconds: end === 'time' ? s.endConditionValue : null, metres: end === 'distance' ? s.endConditionValue : null,
      heartRate: target.startsWith('heart.rate') ? bounds(s.targetValueOne, s.targetValueTwo) : null, watts: target.startsWith('power') ? bounds(s.targetValueOne, s.targetValueTwo) : null,
      speed: /^(pace|speed)/.test(target) ? bounds(s.targetValueOne, s.targetValueTwo) : null, zone: s.zoneNumber ?? null, cadence: second === 'cadence' ? bounds(s.secondaryTargetValueOne, s.secondaryTargetValueTwo) : null };
  });
}
export function recordedSteps(list = []) {
  const flat = [];   // a repeat says: again from step `durationValue` on, `targetValue` times in total
  for (const [i, s] of list.entries()) {
    if (s.durationType === 'REPEAT_UNTIL_STEPS_CMPLT') {
      const from = flat.findIndex((f) => f.index === s.durationValue);
      if (from >= 0) flat.push({ index: s.stepIndex ?? i, repeat: s.targetValue ?? 1, steps: flat.splice(from).map(({ index: _i, ...rest }) => rest) });
      continue;
    }
    const limits = bounds(s.targetValueLow || null, s.targetValueHigh || null);
    flat.push({ index: s.stepIndex ?? i, kind: s.intensity?.toLowerCase() ?? null, note: s.notes ?? null, seconds: s.durationType === 'TIME' ? s.durationValue : null, metres: s.durationType === 'DISTANCE' ? s.durationValue : null,
      heartRate: s.targetType === 'HEART_RATE' ? limits : null, watts: s.targetType?.startsWith('POWER') ? limits : null, speed: s.targetType === 'SPEED' ? limits : null, zone: s.targetValue || null, cadence: null });
  }
  return flat.map(({ index: _index, ...rest }) => rest);
}
// The steps of a workout that is still to come.
export async function stepsAhead(plannedId) {
  const row = await db.queryOne(`SELECT payload FROM "RawRecords" WHERE source = 'garmin' AND kind = 'planned_workout' AND key = $1 AND status = 'ok'`, [plannedId]);
  return (row?.payload.workout?.workoutSegments ?? []).flatMap((s) => plannedSteps(s.workoutSteps));
}

// The seconds below, within and above the target heart rate of a workout that is mostly one steady step. Null for intervals.
export function inTarget(steps, series) {
  const steady = steps.filter((s) => s.seconds > 0), total = steady.reduce((n, s) => n + s.seconds, 0), main = steady.toSorted((a, b) => b.seconds - a.seconds)[0];
  if (!main?.heartRate || steps.some((s) => s.repeat) || main.seconds < total / 2) return null;
  const [low, high] = main.heartRate, seconds = zoneSeconds(series, 'directHeartRate', [0, low, high + 1]);
  return seconds && { low, high, below: seconds[0], within: seconds[1], above: seconds[2] };
}

const celsius = (f) => (f == null ? null : Math.round((f - 32) / 1.8));
const DETAILS = ['averageRunCadence', 'averageBikeCadence', 'strideLength', 'groundContactTime', 'verticalOscillation', 'trainingEffect', 'anaerobicTrainingEffect', 'maxPower', 'elevationLoss', 'averageTemperature', 'recoveryHeartRate'];

export async function loadActivity(source, id) {
  const a = await db.queryOne(`SELECT source, id, day::text AS day, "startTime", name, type, "distanceKm"::float AS km, "durationSeconds"::float AS seconds, "elevationGain"::float AS climb,
    "averageHeartRate"::float AS "heartRate", "maxHeartRate"::float, "averagePower"::float, "normalizedPower"::float, "trainingLoad"::float AS load, calories::float, "workoutId",
    "aboveZone1Seconds"::float, label, "labelBy" FROM "Activities" WHERE source = $1 AND id = $2`, [source, id]);
  if (!a) return null;
  const [{ rows }, meter, tests, { entries }] = await Promise.all([
    db.query(`SELECT kind, payload FROM "RawRecords" WHERE source = $1 AND key = $2 AND status = 'ok' AND kind = ANY($3)`, [source, id,
      ['activity_detail', 'activity_series', 'activity_splits', 'activity_hr_zones', 'activity_power_zones', 'activity_weather', 'activity_workouts', 'activity_file']]),
    meterOf(source, id), confirmedTests(), loadPlan(a.day, a.day)]);
  const factor = 1 + (meter?.percent ?? 0) / 100;
  const of = Object.fromEntries(rows.map((r) => [r.kind.slice(9), r.kind === 'activity_file' ? true : correctPower(r.payload, factor)]));
  const zones = (list) => (Array.isArray(list) ? list.map((z) => ({ name: `Zone ${z.zoneNumber}`, low: z.zoneLowBoundary, seconds: z.secsInZone })) : []);
  const powerZones = zones(of.power_zones), counted = factor !== 1 && zoneSeconds(of.series, 'directPower', powerZones.map((z) => z.low));
  const test = testFor(tests, sportGroup(a.type), a.day), tested = (test?.zones ?? []).filter((z) => z.heartRateLow != null || z.heartRateHigh != null);
  const lows = tested.map((z) => z.heartRateLow ?? 0), inTest = zoneSeconds(of.series, 'directHeartRate', lows);
  const line = of.series?.geoPolylineDTO?.polyline, w = of.weather, d = of.detail?.summaryDTO ?? {};
  const entry = entries.find((e) => ['done'].includes(e.status) && e.activities.some((x) => x.id === id));
  const attached = Array.isArray(of.workouts) && of.workouts[0] ? recordedSteps(of.workouts[0].steps ?? []) : [], steps = attached.length || !entry?.plannedId ? attached : await stepsAhead(entry.plannedId);
  const { workoutId: _w, aboveZone1Seconds: _z, label: _l, labelBy: _b, ...activity } = a;
  return {
    activity: { ...activity, sport: sportGroup(a.type), description: of.detail?.description ?? null, countsAs: classify(a) },
    details: Object.fromEntries(DETAILS.filter((k) => d[k] != null).map((k) => [k, d[k]])), benefit: d.trainingEffectLabel?.toLowerCase() ?? null, meter,
    series: timeline(of.series), route: (Array.isArray(line) ? line : []).filter((p) => p.lat != null && p.lon != null).map((p) => [p.lat, p.lon]),
    laps: (of.splits?.lapDTOs ?? []).map((l) => ({ n: l.lapIndex, metres: l.distance, seconds: l.duration, heartRate: l.averageHR ?? null, maxHeartRate: l.maxHR ?? null, speed: l.averageSpeed ?? null,
      climb: l.elevationGain ?? null, power: l.averagePower ?? null, cadence: l.averageRunCadence ?? l.averageBikeCadence ?? null })),
    zones: zones(of.hr_zones), powerZones: counted ? powerZones.map((z, i) => ({ ...z, seconds: counted[i] })) : powerZones,
    test: test && { id: test.id, day: test.day, title: test.title, thresholds: test.thresholds, zones: inTest ? tested.map((z, i) => ({ name: z.name, low: lows[i], high: z.heartRateHigh, seconds: inTest[i] })) : [] },
    weather: w?.temp != null ? { temperature: celsius(w.temp), feelsLike: celsius(w.apparentTemp), sky: w.weatherTypeDTO?.desc ?? null, humidity: w.relativeHumidity ?? null } : null,
    plan: entry ? { name: entry.name, plannedSeconds: entry.plannedSeconds, share: entry.share, note: entry.note, steps, target: inTarget(steps, of.series), linked: attached.length > 0,
      execution: execution(of.workouts?.[0]?.steps, (of.splits?.lapDTOs ?? []).map((l) => ({ step: l.wktStepIndex, seconds: l.duration, metres: l.distance, heartRate: l.averageHR, speed: l.averageSpeed, power: l.averagePower }))) } : null,
    file: Boolean(of.file),
  };
}
