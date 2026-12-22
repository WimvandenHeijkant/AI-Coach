// The route planner: BRouter, on this server, on OpenStreetMap data. Nothing here goes to the internet.
import { eventOf, metres, parseTags } from './analyze.js';

const URL_ = () => process.env.BROUTER_URL?.replace(/\/$/, '');
export const routingOn = () => Boolean(URL_());
export const PROFILES = { follow: 'aicoach-follow', road: 'aicoach-road', gravel: 'aicoach-gravel', run: 'aicoach-run' };

export class NoMap extends Error {}
export class Unreachable extends Error {}

// A route through the points [[lat, lon], ...], as a line with its roads (see analyze.js).
export async function route(points, profile, { fetcher = fetch } = {}) {
  const lonlats = points.map(([lat, lon]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join('|');
  const query = new URLSearchParams({ lonlats, profile, alternativeidx: '0', format: 'geojson' });
  let res;
  try {
    res = await fetcher(`${URL_()}/brouter?${query}`, { signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Unreachable('The route planner cannot be reached');
  }
  const text = await res.text();
  if (!res.ok || !text.startsWith('{')) {
    if (/datafile .* not found/i.test(text)) throw new NoMap('No map data for this area');
    throw new Error(/target island|not mapped|position not/i.test(text) ? 'No road near one of the points' : 'The route planner found no route');
  }
  return readFeature(JSON.parse(text).features[0]);
}

export function readFeature(feature) {
  const line = [];
  for (const [lon, lat, ele] of feature.geometry.coordinates) {
    const p = { lat, lon, ele: ele ?? null, d: 0 };
    if (line.length) p.d = line.at(-1).d + metres(line.at(-1), p);
    line.push(p);
  }
  const [head, ...rows] = feature.properties.messages ?? [];
  const col = Object.fromEntries((head ?? []).map((name, i) => [name, i]));
  const total = rows.reduce((n, r) => n + Number(r[col.Distance]), 0) || 1, scale = (line.at(-1)?.d ?? 0) / total;
  const segments = [], events = [];
  let at = 0;
  for (const r of rows) {
    const length = Number(r[col.Distance]) * scale;
    segments.push({ from: at, to: at + length, tags: parseTags(r[col.WayTags]) });
    at += length;
    const kind = eventOf(r[col.NodeTags]);
    if (kind) events.push({ at, kind });
  }
  return { line, segments, events, metres: line.at(-1)?.d ?? 0 };
}

// A recorded track laid on the roads: a route between points about every `every` metres, pair by pair.
// Where the route goes far round, the track went where the map has no road: that part stays unknown.
// track: [{ lat, lon, d }] with d in metres of the activity.
export async function matchTrack(track, { every = 300, route: routeOf = route } = {}) {
  const marks = [track[0]];
  for (const p of track) if (p.d - marks.at(-1).d >= every) marks.push(p);
  if (marks.at(-1) !== track.at(-1)) marks.push(track.at(-1));
  const line = [], segments = [], events = [];
  let noMap = 0, unknown = 0;
  for (let i = 1; i < marks.length; i++) {
    const a = marks[i - 1], b = marks[i], length = b.d - a.d;
    if (length <= 0) continue;
    let part = null;
    try {
      part = await routeOf([[a.lat, a.lon], [b.lat, b.lon]], 'aicoach-follow');
    } catch (e) {
      if (e instanceof Unreachable) throw e;
      if (e instanceof NoMap) noMap += length;
    }
    if (!part || part.metres > 1.25 * length + 40 || part.metres < 0.5 * length - 40) {
      unknown += length;
      segments.push({ from: a.d, to: b.d, tags: null });
      line.push(...track.filter((p) => p.d >= a.d && p.d < b.d).map(({ lat, lon, ele, d }) => ({ lat, lon, ele: ele ?? null, d })));
      continue;
    }
    const k = length / (part.metres || 1), shift = (x) => a.d + x * k;
    line.push(...part.line.slice(0, -1).map((p) => ({ ...p, d: shift(p.d) })));
    segments.push(...part.segments.map((s) => ({ from: shift(s.from), to: shift(s.to), tags: s.tags })));
    events.push(...part.events.filter((e) => e.at < part.metres - 1).map((e) => ({ ...e, at: shift(e.at) })));
  }
  const last = track.at(-1);
  line.push({ lat: last.lat, lon: last.lon, ele: last.ele ?? null, d: last.d });
  const total = last.d - track[0].d || 1;
  return { line, segments, events, metres: last.d, known: 1 - unknown / total, noMap: noMap / total };
}
