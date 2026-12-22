// What a route is like, from the roads under it: pure functions, without the database or the route planner.
//
// A route here is a line with its roads:
//   line:     [{ lat, lon, ele, d }]                 d: metres from the start
//   segments: [{ from, to, tags }]                   tags: the OpenStreetMap tags of the road, null where it is not known
//   events:   [{ at, kind }]                         lights, giveWay, roundabout, barrier, crossing, calming, turn
// From that come sections (the route in a few parts, for reading) and clear stretches (where you can keep going).

export const HARD = new Set(['lights', 'giveWay', 'roundabout', 'barrier', 'crossing', 'turn']);   // you slow down or stop
const UNPAVED = /^(unpaved|gravel|fine_gravel|compacted|dirt|earth|ground|grass|sand|mud|pebblestone|wood|woodchips|rock|grass_paver|unhewn_cobblestone)$/;
const KINDS = [
  ['cycle path', (t) => t.highway === 'cycleway' || (/^(path|footway|bridleway)$/.test(t.highway) && t.bicycle === 'designated')],
  ['track', (t) => t.highway === 'track'],
  ['path', (t) => /^(path|footway|pedestrian|steps|bridleway)$/.test(t.highway)],
  ['street', (t) => /^(residential|living_street)$/.test(t.highway)],
  ['small road', (t) => /^(service|unclassified|road)$/.test(t.highway)],
  ['road', (t) => /^tertiary/.test(t.highway)],
  ['main road', (t) => /^(secondary|primary|trunk)/.test(t.highway)],
];

const RAD = Math.PI / 180;
export const metres = (a, b) => {
  const x = (b.lon - a.lon) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD), y = (b.lat - a.lat) * RAD;
  return 6371000 * Math.hypot(x, y);
};
export const bearing = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * RAD), b.lat - a.lat) / RAD + 360) % 360;
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const direction = (degrees) => COMPASS[Math.round(degrees / 45) % 8];
const round = (v, n = 0) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** n) / 10 ** n);

export function parseTags(text) {
  const tags = {};
  for (const pair of (text ?? '').split(' ')) {
    const i = pair.indexOf('=');
    if (i > 0) tags[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return tags;
}

export function roadOf(tags) {
  if (!tags) return null;
  const kind = KINDS.find(([, is]) => is(tags))?.[0] ?? 'other';
  const surface = tags.surface ?? tags['cycleway:surface'];
  const paved = surface ? !UNPAVED.test(surface) : kind === 'track' ? tags.tracktype === 'grade1' : kind === 'path' ? null : true;
  // OpenStreetMap seldom says it outright; streets, low limits and lamps say it too
  const limit = Number.parseInt(tags.maxspeed, 10);
  const builtUp = Number(tags.estimated_town_class ?? 0) >= 3 || /^(residential|living_street|pedestrian)$/.test(tags.highway) || (limit > 0 && limit <= 50) || tags.lit === 'yes';
  return { kind, paved, builtUp, traffic: Number(tags.estimated_traffic_class ?? 0),
    cycleLane: /lane|track/.test(tags.cycleway ?? tags['cycleway:right'] ?? tags['cycleway:both'] ?? ''), maxspeed: Number.parseInt(tags.maxspeed, 10) || null,
    roundabout: tags.junction === 'roundabout' };
}

export function eventOf(nodeTags) {
  const t = parseTags(nodeTags);
  if (t.highway === 'traffic_signals' || t.crossing === 'traffic_signals') return 'lights';
  if (/^(stop|give_way)$/.test(t.highway)) return 'giveWay';
  if (t.highway === 'mini_roundabout') return 'roundabout';
  if (t.barrier && !/^(kerb|no|entrance)$/.test(t.barrier)) return 'barrier';
  if (t.highway === 'crossing') return 'crossing';
  if (t.traffic_calming) return 'calming';
  return null;
}

// Where the line bends sharply: more than 60 degrees over about 25 metres on each side.
export function turns(line, angle = 60, reach = 25) {
  const found = [];
  for (let i = 1, back = 0, ahead = 1; i < line.length - 1; i++) {
    while (back < i && line[i].d - line[back + 1].d >= reach) back++;
    ahead = Math.max(ahead, i + 1);
    while (ahead < line.length - 1 && line[ahead].d - line[i].d < reach) ahead++;
    if (line[i].d - line[back].d < reach / 2 || line[ahead].d - line[i].d < reach / 2) continue;
    const change = Math.abs(((bearing(line[i], line[ahead]) - bearing(line[back], line[i]) + 540) % 360) - 180);
    if (change > angle && !(found.length && line[i].d - found.at(-1).at < reach * 1.5)) found.push({ at: line[i].d, kind: 'turn' });
  }
  return found;
}

// Roundabouts are ways, the rest are points.
// One junction can have several lights or crossings: those within 40 m count once.
export function allEvents(segments, nodeEvents, line) {
  const list = [...nodeEvents, ...turns(line)];
  segments.forEach((s, i) => { if (roadOf(s.tags)?.roundabout && !roadOf(segments[i - 1]?.tags)?.roundabout) list.push({ at: s.from, kind: 'roundabout' }); });
  const last = {};
  return list.sort((a, b) => a.at - b.at).filter((e) => { const keep = !(e.kind in last) || e.at - last[e.kind] > 40; last[e.kind] = e.at; return keep; });
}

// Measured values over a part of an activity: points [{ d, t, speed, heartRate, power }].
export function effort(points, from, to) {
  if (!points?.length) return null;
  const inside = points.filter((p) => p.d >= from && p.d <= to);
  const at = (d) => points.find((p) => p.d >= d) ?? points.at(-1);
  const seconds = at(to).t - at(from).t;
  const avg = (k) => { const v = inside.map((p) => p[k]).filter((x) => x != null && x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  return seconds > 0 ? { minutes: round(seconds / 60, 1), speedKmh: round(((to - from) / seconds) * 3.6, 1), heartRate: round(avg('heartRate')) } : null;
}

function climb(line, from, to) {
  let up = 0, down = 0, last = null;
  for (const p of line) {
    if (p.d < from || p.d > to || p.ele == null) continue;
    if (last != null) { const diff = p.ele - last; if (diff > 0) up += diff; else down -= diff; }
    last = p.ele;
  }
  return { climbM: round(up), descentM: round(down) };
}

const stopsPerKm = (events, from, to) => events.filter((e) => e.at >= from && e.at < to && /^(lights|giveWay|crossing)$/.test(e.kind)).length / Math.max((to - from) / 1000, 0.3);

function counts(events, from, to) {
  const c = {};
  for (const e of events) if (e.at >= from && e.at < to) c[e.kind] = (c[e.kind] ?? 0) + 1;
  return c;
}

const mainGroup = (pieces) => {
  const by = {};
  for (const s of pieces) by[groupOf(s.road)] = (by[groupOf(s.road)] ?? 0) + s.to - s.from;
  return Object.entries(by).sort((a, b) => b[1] - a[1])[0][0];
};
const groupOf = (road) => (road ? `${road.builtUp ? 'in town' : 'outside town'}|${road.paved === false ? 'unpaved' : road.kind}` : 'unknown');

// The route in parts of at least `least` metres, each with what it is like.
export function sections({ line, segments, events, points = null }, least = 400) {
  const parts = [];
  for (const s of segments) {
    const road = roadOf(s.tags), group = groupOf(road), last = parts.at(-1);
    if (last && last.group === group) { last.to = s.to; last.pieces.push({ ...s, road }); } else parts.push({ group, from: s.from, to: s.to, pieces: [{ ...s, road }] });
  }
  // short parts go with the one before them, and then neighbours that are alike become one
  const join = (i) => { parts[i - 1].to = parts[i].to; parts[i - 1].pieces.push(...parts[i].pieces); parts.splice(i, 1); };
  for (let i = parts.length - 1; i > 0; i--) if (parts[i].to - parts[i].from < least) join(i);
  if (parts.length > 1 && parts[0].to - parts[0].from < least) { parts[1].from = parts[0].from; parts[1].pieces.unshift(...parts[0].pieces); parts.shift(); }
  for (const p of parts) p.group = mainGroup(p.pieces);
  for (let i = parts.length - 1; i > 0; i--) if (parts[i].group === parts[i - 1].group) join(i);
  const clear = clearStretches({ segments, events }, 0);
  return parts.map((p) => {
    const length = (f) => p.pieces.filter(f).reduce((n, s) => n + s.to - s.from, 0), total = p.to - p.from || 1;
    const byKind = {};
    for (const s of p.pieces) if (s.road) byKind[s.road.kind] = (byKind[s.road.kind] ?? 0) + s.to - s.from;
    const main = Object.entries(byKind).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const known = length((s) => s.road);
    const busy = known ? length((s) => s.road?.traffic >= 4) / known : 0;
    const speeds = p.pieces.map((s) => s.road?.maxspeed).filter(Boolean);
    const longest = Math.max(0, ...clear.map((c) => Math.min(c.to, p.to) - Math.max(c.from, p.from)));
    return {
      fromKm: round(p.from / 1000, 1), toKm: round(p.to / 1000, 1), km: round(total / 1000, 1),
      road: main, inTown: known ? length((s) => s.road?.builtUp) / known >= 0.5 || stopsPerKm(events, p.from, p.to) >= 4 : null,
      surface: known ? (length((s) => s.road?.paved === false) / known > 0.5 ? 'unpaved' : length((s) => s.road?.paved === false) / known > 0.15 ? 'mixed' : 'paved') : null,
      traffic: known ? (busy > 0.5 ? 'busy' : busy > 0.15 ? 'some' : 'quiet') : null,
      cycleLane: length((s) => s.road?.cycleLane) / total > 0.5 || null,
      maxspeedKmh: speeds.length ? Math.max(...speeds) : null,
      unknownKm: known < total * 0.9 ? round((total - known) / 1000, 1) : null,
      stops: counts(events, p.from, p.to), longestClearKm: round(longest / 1000, 1),
      ...climb(line, p.from, p.to), effort: effort(points, p.from, p.to),
    };
  });
}

// Where you can keep going: nothing that makes you slow down or stop, and the road is known.
export function clearStretches({ segments, events }, least = 1000) {
  const breaks = events.filter((e) => HARD.has(e.kind)).map((e) => e.at);
  const out = [];
  let start = null, end = null;
  const close = () => { if (start != null && end - start >= least) out.push({ from: start, to: end }); start = null; };
  for (const s of segments) {
    if (!s.tags || roadOf(s.tags).roundabout) { close(); continue; }
    if (start == null) start = s.from;
    end = s.to;
  }
  close();
  // split at every break
  return out.flatMap(({ from, to }) => {
    const cuts = [from, ...breaks.filter((b) => b > from && b < to), to];
    return cuts.slice(1).map((c, i) => ({ from: cuts[i], to: c })).filter((x) => x.to - x.from >= least);
  });
}

// A clear stretch in full: what it is like, and the line itself (every ~100 m) for finding it again.
export function describeStretch(route, { from, to }, home = null) {
  const pieces = route.segments.filter((s) => s.to > from && s.from < to).map((s) => ({ length: Math.min(s.to, to) - Math.max(s.from, from), road: roadOf(s.tags) }));
  const share = (f) => pieces.filter((p) => p.road && f(p.road)).reduce((n, p) => n + p.length, 0) / (to - from);
  const byKind = {};
  for (const p of pieces) if (p.road) byKind[p.road.kind] = (byKind[p.road.kind] ?? 0) + p.length;
  const geometry = sample(route.line.filter((p) => p.d >= from && p.d <= to), 100);
  const first = geometry[0], last = geometry.at(-1);
  return {
    fromKm: round(from / 1000, 2), toKm: round(to / 1000, 2), km: round((to - from) / 1000, 2),
    road: Object.entries(byKind).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, inTown: share((r) => r.builtUp) >= 0.5, paved: share((r) => r.paved !== false) >= 0.85,
    traffic: share((r) => r.traffic >= 4) > 0.3 ? 'busy' : 'quiet', ...climb(route.line, from, to),
    heading: first && last ? direction(bearing(first, last)) : null,
    fromHome: home && first ? { km: round(metres(home, first) / 1000, 1), direction: direction(bearing(home, first)) } : null,
    effort: effort(route.points, from, to),
    line: geometry.map((p) => [round(p.lat, 5), round(p.lon, 5)]),
  };
}

export function sample(line, every) {
  if (line.length < 3) return line;
  const out = [line[0]];
  for (const p of line) if (p.d - out.at(-1).d >= every) out.push(p);
  if (out.at(-1) !== line.at(-1)) out.push(line.at(-1));
  return out;
}

// ── a workout on a route ────────────────────────────────────────────────
// Steps as plannedSteps gives them, made flat: [{ minutes | km, hard }]. A hard step is an interval of at most 40 minutes;
// a long "interval" is an endurance ride or run.
export function blocksOf(steps, times = 1) {
  const out = [];
  for (let n = 0; n < times; n++) {
    for (const s of steps) {
      if (s.repeat) { out.push(...blocksOf(s.steps, s.repeat)); continue; }
      const minutes = s.seconds ? s.seconds / 60 : null, km = s.metres ? s.metres / 1000 : null;
      if (minutes == null && km == null) continue;
      out.push({ minutes, km, hard: s.kind === 'interval' && (minutes ?? 0) <= 40 && (km ?? 0) <= 15, kind: s.kind });
    }
  }
  return out;
}

// Rides or runs the workout along the route: easy parts where they come, each hard part on a clear stretch,
// riding on easy to the next one when it does not fit where it would start.
// speeds in metres per second: { easy, hard }. stretches: [{ from, to }] in metres.
export function fitWorkout(blocks, stretches, speeds, routeMetres) {
  let at = 0, extra = 0;
  const hard = [];
  for (const b of blocks) {
    const length = b.km != null ? b.km * 1000 : b.minutes * 60 * (b.hard ? speeds.hard : speeds.easy);
    if (!b.hard) { at += length; continue; }
    const on = stretches.find((s) => s.to - Math.max(s.from, at) >= length && s.to > at);
    const start = on ? Math.max(on.from, at) : at;
    if (on) extra += start - at;
    hard.push({ fromKm: round(start / 1000, 1), toKm: round((start + length) / 1000, 1), fits: Boolean(on), easyBeforeKm: on && start > at ? round((start - at) / 1000, 1) : null, stretch: on ?? null });
    at = start + length;
  }
  return { hardParts: hard.length, fitting: hard.filter((h) => h.fits).length, neededKm: round(at / 1000, 1), extraEasyKm: round(extra / 1000, 1),
    routeKm: round(routeMetres / 1000, 1), longEnough: at <= routeMetres * 1.02, parts: hard };
}
