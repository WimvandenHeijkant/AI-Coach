// Power meters and their correction. The view "Activities" corrects averages; this does the rest of an activity.
import * as db from './db/connection.js';

const POWER = /power$|^max(Avg)?Power|^totalWork$/i;   // not the angles, such as leftPowerPhaseEnd
const round = (v, digits = 0) => Math.round(v * 10 ** digits) / 10 ** digits;

// A copy of what Garmin stored about an activity, with every power value times `factor`.
export function correctPower(value, factor) {
  if (factor === 1 || !value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => correctPower(v, factor));
  if (Array.isArray(value.metricDescriptors) && Array.isArray(value.activityDetailMetrics)) {
    const columns = new Set(value.metricDescriptors.filter((d) => /^(direct|sumAccumulated)Power$/.test(d.key)).map((d) => d.metricsIndex));
    return { ...value, activityDetailMetrics: value.activityDetailMetrics.map((m) => ({ ...m, metrics: m.metrics.map((v, i) => (columns.has(i) && v != null ? round(v * factor) : v)) })) };
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    if (typeof v !== 'number') return [k, correctPower(v, factor)];
    if (k === 'intensityFactor') return [k, round(v * factor, 3)];
    if (k === 'trainingStressScore') return [k, round(v * factor ** 2, 1)];
    return [k, POWER.test(k) ? round(v * factor) : v];
  }));
}

// The seconds per zone, from the measurements: after a correction Garmin's own count no longer holds.
export function zoneSeconds(series, key, lows) {
  const at = Object.fromEntries((series?.metricDescriptors ?? []).map((d) => [d.key, d.metricsIndex])), t = at.sumDuration, v = at[key];
  if (t == null || v == null || !lows.length) return null;
  const seconds = lows.map(() => 0), points = (series.activityDetailMetrics ?? []).map((p) => p.metrics).filter((m) => m[t] != null);
  points.forEach((m, i) => {
    const step = i ? m[t] - points[i - 1][t] : 0, zone = m[v] == null ? -1 : lows.findLastIndex((low) => m[v] >= low);
    if (zone >= 0 && step > 0) seconds[zone] += step;
  });
  return seconds;
}

export const meterOf = (source, id) => db.queryOne(
  `SELECT q.serial, m.name, COALESCE(m.percent, 0)::float AS percent FROM (SELECT power_meter($1, $2) AS serial) q
   LEFT JOIN "PowerMeters" m ON m.serial = q.serial WHERE q.serial IS NOT NULL`, [source, id]);

// Every power meter that was used, with what it measured, uncorrected. Watts per heartbeat lets you compare them.
export async function powerMeters() {
  const { rows } = await db.query(
    `SELECT s->>'serialNumber' AS serial, max(s->>'manufacturer') AS manufacturer, count(*)::int AS rides, min(r.day)::text AS "firstDay", max(r.day)::text AS "lastDay",
            avg(json_number(r.payload, 'avgPower'))::float AS watts, avg(json_number(r.payload, 'averageHR'))::float AS "heartRate",
            (avg(json_number(r.payload, 'avgPower') / NULLIF(json_number(r.payload, 'averageHR'), 0)))::float AS "wattsPerBeat",
            max(m.name) AS name, COALESCE(max(m.percent), 0)::float AS percent
     FROM "RawRecords" r JOIN "RawRecords" d ON d.source = r.source AND d.kind = 'activity_detail' AND d.key = r.key AND d.status = 'ok'
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.payload#>'{metadataDTO,sensors}') = 'array' THEN d.payload#>'{metadataDTO,sensors}' ELSE '[]' END) s
     LEFT JOIN "PowerMeters" m ON m.serial = s->>'serialNumber'
     WHERE r.source = 'garmin' AND r.kind = 'activity' AND r.status = 'ok' AND json_number(r.payload, 'avgPower') > 0
       AND s->>'antplusDeviceType' = 'BIKE_POWER' AND s->>'serialNumber' IS NOT NULL
     GROUP BY 1 ORDER BY rides DESC`);
  return rows;
}

export const correctMeter = (serial, { name, percent }) => db.query(
  `INSERT INTO "PowerMeters" (serial, name, percent) VALUES ($1, $2, $3)
   ON CONFLICT (serial) DO UPDATE SET name = excluded.name, percent = excluded.percent, "updatedAt" = now()`, [serial, name || null, percent]);

// ── sensors ──────────────────────────────────────────────────────────────
// Every sensor seen in an activity, one row per device, with its name and battery where Garmin knows them.
export async function sensors() {
  const [used, known] = await Promise.all([
    db.query(`SELECT s->>'serialNumber' AS serial, array_agg(DISTINCT COALESCE(s->>'antplusDeviceType', s->>'bleDeviceType', 'OTHER')) AS kinds, max(s->>'manufacturer') AS manufacturer, max(s->>'sku') AS sku,
                count(DISTINCT r.key)::int AS activities, min(r.day)::text AS "firstDay", max(r.day)::text AS "lastDay", (array_agg(s->>'batteryStatus' ORDER BY r.day DESC))[1] AS battery
              FROM "RawRecords" r CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload#>'{metadataDTO,sensors}') = 'array' THEN r.payload#>'{metadataDTO,sensors}' ELSE '[]' END) s
              WHERE r.source = 'garmin' AND r.kind = 'activity_detail' AND r.status = 'ok' AND s->>'serialNumber' IS NOT NULL GROUP BY 1 ORDER BY "lastDay" DESC, activities DESC`),
    db.queryOne(`SELECT payload FROM "RawRecords" WHERE source = 'garmin' AND kind = 'sensors' AND status = 'ok' ORDER BY day DESC NULLS LAST LIMIT 1`),
  ]);
  const list = Array.isArray(known?.payload) ? known.payload : [];
  return used.rows.map(({ sku, ...u }) => {
    const same = list.filter((k) => sku && k.partNumber === sku), match = list.find((k) => String(k.serialNumber) === u.serial) ?? (same.length === 1 ? same[0] : null);
    return { ...u, name: match?.deviceName ?? null, battery: match?.batteryStatus ?? u.battery ?? null };
  });
}

// Watts per heartbeat above rest, in steady stretches of 5 minutes: the middle value of a ride. Null if there are too few.
const REST = 50, STRETCH = 300, WARM_UP = 2, middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
export function wattsPerBeat(series) {
  const at = Object.fromEntries((series?.metricDescriptors ?? []).map((d) => [d.key, d.metricsIndex])), keys = ['directPower', 'directHeartRate'].map((k) => at[k]);
  if (at.sumDuration == null || keys.some((k) => k == null)) return null;
  const groups = Map.groupBy((series.activityDetailMetrics ?? []).map((p) => p.metrics).filter((m) => m[at.sumDuration] != null && keys.every((k) => m[k] != null)), (m) => Math.floor(m[at.sumDuration] / STRETCH));
  const values = [...groups].filter(([n, part]) => n >= WARM_UP && part.length >= 5).map(([, part]) => keys.map((k) => part.reduce((sum, m) => sum + m[k], 0) / part.length))
    .filter(([watts, beats]) => watts > 100 && beats > 100).map(([watts, beats]) => watts / (beats - REST));
  return values.length >= 4 ? middle(values) : null;
}

// How far two meters are apart, from rides outside within 60 days of each other: over a season form changes too much.
// Which of the two is right it cannot tell. rides: [{ serial, day, indoor, value }], uncorrected; percents: the corrections now.
const NEAR = 60 * 86400e3, ENOUGH = 5;
export function compareMeters(rides, percents = {}) {
  const factor = (serial) => 1 + (percents[serial] ?? 0) / 100;
  const groups = Map.groupBy(rides.filter((r) => !r.indoor && r.value != null), (r) => r.serial), result = {};
  for (const [serial, mine] of groups) {
    for (const [other, theirs] of groups) {
      if (other === serial) continue;
      const ratios = mine.flatMap((r) => {
        const near = theirs.filter((t) => Math.abs(Date.parse(t.day) - Date.parse(r.day)) <= NEAR);
        return near.length < 2 ? [] : [(middle(near.map((t) => t.value)) * factor(other)) / r.value];
      });
      if (ratios.length < ENOUGH || ratios.length <= (result[serial]?.rides ?? 0)) continue;
      const percent = Math.round((middle(ratios) - 1) * 100);   // the whole correction that would make them agree
      result[serial] = { with: other, rides: ratios.length, percent, clear: Math.abs(percent - (percents[serial] ?? 0)) >= 4 };
    }
  }
  return result;
}
let compared = { stamp: null, rides: [] };   // reading all rides takes a second, so only when there is a new one
export async function meterComparison(percents) {
  const from = `FROM "RawRecords" a JOIN "RawRecords" s ON s.source = a.source AND s.kind = 'activity_series' AND s.key = a.key AND s.status = 'ok'
    WHERE a.source = 'garmin' AND a.kind = 'activity' AND a.status = 'ok' AND json_number(a.payload, 'avgPower') > 0`;
  const { stamp } = await db.queryOne(`SELECT count(*) || ' ' || COALESCE(max(a.day)::text, '') AS stamp ${from}`);
  if (stamp !== compared.stamp) {
    const { rows } = await db.query(`SELECT a.key, a.day::text AS day, power_meter(a.source, a.key) AS serial, a.payload#>>'{activityType,typeKey}' ~ 'indoor|virtual' AS indoor ${from}`);
    const rides = [];
    for (const r of rows.filter((x) => x.serial)) {   // one at a time: a ride is half a megabyte
      const { payload } = await db.queryOne(`SELECT payload FROM "RawRecords" WHERE source = 'garmin' AND kind = 'activity_series' AND key = $1`, [r.key]);
      rides.push({ ...r, value: wattsPerBeat(payload) });
    }
    compared = { stamp, rides };
  }
  return compareMeters(compared.rides, percents);
}
