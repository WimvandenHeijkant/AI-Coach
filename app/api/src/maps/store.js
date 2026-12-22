// Routes: what the roads of recorded activities are like, the stretches you use, and routes made by an assistant.
// Coordinates stay in this database. What goes to an assistant says where in words: km from home and a direction.
import { z } from 'zod';
import * as db from '../db/connection.js';
import { sportGroup } from '../sports.js';
import { stepsAhead } from '../activity.js';
import { PREFIX } from '../coachWorkouts.js';
import { NoMap, Unreachable, PROFILES, matchTrack, route, routingOn } from './brouter.js';
import { allEvents, bearing, blocksOf, clearStretches, describeStretch, direction, fitWorkout, metres, sample, sections } from './analyze.js';

export const VERSION = 1;
const LEAST = { running: 600, walking: 600, cycling: 1000 };   // the shortest clear stretch worth keeping
const SECTION = { running: 500, walking: 500, cycling: 1000 };   // and the shortest section
const ROUTE_SPORTS = /cycl|bik|ride|run|walk|hik/, INDOOR = /indoor|virtual|treadmill|trainer|track_cycling/;
export const MOST_COURSES_PER_DAY = 5;
const explain = (message, status = 400) => Object.assign(new Error(message), { explain: true, status });
const round = (v, n = 0) => (v == null ? null : Math.round(v * 10 ** n) / 10 ** n);

// ── reading a recorded activity ─────────────────────────────────────────
// The track from Garmin's series (with distance, time and heart rate), or else from its polyline.
export function trackOf(series, polyline) {
  const at = Object.fromEntries((series?.metricDescriptors ?? []).map((d) => [d.key, d.metricsIndex]));
  let points = [];
  if (at.directLatitude != null && at.directLongitude != null && at.sumDistance != null) {
    points = (series.activityDetailMetrics ?? []).map(({ metrics: m }) => ({ lat: m[at.directLatitude], lon: m[at.directLongitude], ele: m[at.directElevation] ?? null,
      d: m[at.sumDistance], t: m[at.sumDuration] ?? m[at.sumElapsedDuration] ?? null, heartRate: m[at.directHeartRate] ?? null }))
      .filter((p) => p.lat != null && p.lon != null && p.d != null);
  }
  if (points.length < 2 && Array.isArray(polyline)) {
    points = [];
    for (const p of polyline.filter((x) => x.lat != null && x.lon != null)) {
      const q = { lat: p.lat, lon: p.lon, ele: p.altitude ?? null, d: 0, t: p.time ? p.time / 1000 : null, heartRate: null };
      if (points.length) q.d = points.at(-1).d + metres(points.at(-1), q);
      points.push(q);
    }
    if (points[0]?.t != null) { const t0 = points[0].t; for (const p of points) p.t -= t0; }
  }
  // keep the distance going up, and leave out points that stand still
  const out = [];
  for (const p of points) if (!out.length || p.d > out.at(-1).d) out.push(p);
  return out;
}

export async function analyzeActivity(source, id, { routeOf = route } = {}) {
  const a = await db.queryOne(`SELECT a.type, a.day::text AS day,
      (SELECT payload FROM "RawRecords" WHERE source = a.source AND kind = 'activity_series' AND key = a.id AND status = 'ok') AS series
    FROM "Activities" a WHERE a.source = $1 AND a.id = $2`, [source, id]);
  if (!a) return null;
  const sport = sportGroup(a.type), track = trackOf(a.series, a.series?.geoPolylineDTO?.polyline);
  const base = { source, activityId: id, sport, day: a.day };
  if (track.length < 2 || track.at(-1).d - track[0].d < 300) return { ...base, status: 'no_track' };
  const matched = await matchTrack(track, { route: (points, profile) => routeOf(points, profile) });
  if (matched.noMap > 0.5) return { ...base, status: 'no_map' };
  const r = { line: matched.line, segments: matched.segments, events: allEvents(matched.segments, matched.events, matched.line), points: track };
  return {
    ...base, status: 'ok', km: round(matched.metres / 1000, 2), known: round(matched.known, 3),
    sections: sections(r, SECTION[sport] ?? 500), stretches: clearStretches(r, LEAST[sport] ?? 800).map((s) => describeStretch(r, s)),
    line: sample(track, 100).map((p) => [round(p.lat, 5), round(p.lon, 5), Math.round(p.d)]),
  };
}

async function store(x) {
  await db.query(`INSERT INTO "RouteAnalyses" (source, "activityId", version, status, sport, day, km, known, sections, stretches, line)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (source, "activityId") DO UPDATE SET version = excluded.version, status = excluded.status, sport = excluded.sport, day = excluded.day, km = excluded.km,
      known = excluded.known, sections = excluded.sections, stretches = excluded.stretches, line = excluded.line, "analyzedAt" = now()`,
  [x.source, x.activityId, VERSION, x.status, x.sport, x.day, x.km ?? null, x.known ?? null, j(x.sections), j(x.stretches), j(x.line)]);
  forget();
}
const j = (v) => (v == null ? null : JSON.stringify(v));

// Activities with a track that are not laid on the map yet, newest first. No map data: tried again an hour later, when the maps service may have fetched it.
async function waiting(most) {
  const { rows } = await db.query(`SELECT a.source, a.id FROM "Activities" a
    JOIN "RawRecords" r ON r.source = a.source AND r.kind = 'activity_series' AND r.key = a.id AND r.status = 'ok'
    LEFT JOIN "RouteAnalyses" x ON x.source = a.source AND x."activityId" = a.id
    WHERE a.type ~ $2 AND a.type !~ $3
      AND (x."activityId" IS NULL OR x.version < $1 OR (x.status = 'no_map' AND x."analyzedAt" < now() - interval '1 hour') OR (x.status = 'failed' AND x."analyzedAt" < now() - interval '1 day'))
    ORDER BY a."startTime" DESC LIMIT $4`, [VERSION, ROUTE_SPORTS.source, INDOOR.source, most]);
  return rows;
}

let busy = false;
export async function analyzeWaiting(most = 10) {
  if (busy || !routingOn()) return 0;
  busy = true;
  let done = 0;
  try {
    for (const { source, id } of await waiting(most)) {
      try {
        const x = await analyzeActivity(source, id);
        if (x) await store(x);
      } catch (e) {
        if (e instanceof Unreachable) break;   // the route planner is not there: later
        await store({ source, activityId: id, status: 'failed' });
        console.warn(`Route of activity ${id}: ${e.message}`);
      }
      done++;
    }
  } finally { busy = false; }
  return done;
}

export function startRouteWork(every = 60_000) {
  if (!routingOn()) return;
  const tick = () => analyzeWaiting(15).catch((e) => console.warn('Routes:', e.message));
  setTimeout(tick, 15_000).unref();
  setInterval(tick, every).unref();
}

// Which map tiles (5 by 5 degrees) the maps service should fetch: where you trained at least 20 times in three years.
export async function mapTiles() {
  const { rows } = await db.query(`SELECT floor(lon / 5) * 5 AS lon, floor(lat / 5) * 5 AS lat, count(*)::int AS n FROM (
      SELECT (p->>'lon')::float AS lon, (p->>'lat')::float AS lat FROM (
        SELECT COALESCE(payload#>'{geoPolylineDTO,startPoint}', payload#>'{geoPolylineDTO,polyline,0}') AS p FROM "RawRecords"
        WHERE kind = 'activity_series' AND status = 'ok' AND day > now() - interval '3 years') s) q
    WHERE lon IS NOT NULL AND lat IS NOT NULL GROUP BY 1, 2 HAVING count(*) >= 20 ORDER BY 3 DESC LIMIT 6`);
  return rows.map((r) => `${r.lon < 0 ? 'W' : 'E'}${Math.abs(r.lon)}_${r.lat < 0 ? 'S' : 'N'}${Math.abs(r.lat)}`);
}

// ── home and the stretches you use ──────────────────────────────────────
const cache = new Map();
const forget = () => cache.clear();
async function cached(key, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 3600e3) return hit.value;
  const value = await make();
  cache.set(key, { value, at: Date.now() });
  return value;
}

// Where most activities start, to about 300 m. Only used here, never given out.
export const home = () => cached('home', async () => {
  const { rows } = await db.query(`SELECT line->0 AS p FROM "RouteAnalyses" WHERE status = 'ok' AND line IS NOT NULL AND day > now() - interval '2 years'`);
  const cells = new Map();
  for (const { p } of rows) {
    if (!p) continue;
    const key = `${Math.round(p[0] / 0.003)}:${Math.round(p[1] / 0.0045)}`, c = cells.get(key) ?? { n: 0, lat: 0, lon: 0 };
    cells.set(key, { n: c.n + 1, lat: c.lat + p[0], lon: c.lon + p[1] });
  }
  const top = [...cells.values()].sort((a, b) => b.n - a.n)[0];
  return top ? { lat: top.lat / top.n, lon: top.lon / top.n, activities: top.n } : null;
});

const cell = ([lat, lon]) => `${Math.round(lat / 0.0009)}:${Math.round(lon / 0.0014)}`;   // about 100 by 100 m
const cellsOf = (line) => {
  const set = new Set();
  line.forEach((p, i) => { set.add(cell(p)); if (i) set.add(cell([(p[0] + line[i - 1][0]) / 2, (p[1] + line[i - 1][1]) / 2])); });
  return set;
};
const median = (list) => { const s = list.filter((v) => v != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

// Clear stretches of all activities of a sport, grouped when they lie on the same road: the stretches you use.
export const knownStretches = (sport) => cached(`stretches ${sport}`, async () => {
  const { rows } = await db.query(`SELECT "activityId", day::text AS day, stretches FROM "RouteAnalyses"
    WHERE status = 'ok' AND sport = $1 AND jsonb_typeof(stretches) = 'array' AND jsonb_array_length(stretches) > 0`, [sport]);
  const all = rows.flatMap((r) => r.stretches.map((s, i) => ({ ...s, activityId: r.activityId, day: r.day, id: `s-${r.activityId}-${i}` })))
    .filter((s) => s.line?.length >= 2).sort((a, b) => b.km - a.km);
  const groups = [], byCell = new Map();
  for (const s of all) {
    const mine = cellsOf(s.line), overlap = new Map();
    for (const c of mine) for (const g of byCell.get(c) ?? []) overlap.set(g, (overlap.get(g) ?? 0) + 1);
    const best = [...overlap].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] / mine.size >= 0.6) { groups[best[0]].members.push(s); continue; }
    groups.push({ main: s, members: [s] });
    for (const c of mine) byCell.set(c, [...(byCell.get(c) ?? []), groups.length - 1]);
  }
  const h = await home();
  return groups.map(({ main, members }) => {
    const first = { lat: main.line[0][0], lon: main.line[0][1] }, last = { lat: main.line.at(-1)[0], lon: main.line.at(-1)[1] };
    const activities = new Set(members.map((m) => m.activityId)), days = members.map((m) => m.day).sort();
    return {
      id: main.id, km: main.km, road: main.road, inTown: main.inTown, paved: main.paved, traffic: main.traffic, climbM: main.climbM,
      heading: main.heading, times: activities.size, firstDay: days[0], lastDay: days.at(-1),
      typicalSpeedKmh: median(members.map((m) => m.effort?.speedKmh)), fastestKmh: Math.max(0, ...members.map((m) => m.effort?.speedKmh ?? 0)) || null,
      fromHome: h ? { km: round(metres(h, first) / 1000, 1), direction: direction(bearing(h, first)) } : null,
      endFromHome: h ? { km: round(metres(h, last) / 1000, 1), direction: direction(bearing(h, last)) } : null,
      line: main.line,
    };
  }).sort((a, b) => b.times - a.times || b.km - a.km);
});

export const hideLine = ({ line: _l, ...rest }) => rest;

export async function stretchById(id) {
  for (const sport of ['cycling', 'running', 'walking']) {
    const found = (await knownStretches(sport)).find((s) => s.id === id);
    if (found) return { ...found, sport };
  }
  const [, activityId, i] = /^s-(\d{1,20})-(\d{1,4})$/.exec(id) ?? [];
  const row = activityId && await db.queryOne(`SELECT sport, stretches->$2::int AS s FROM "RouteAnalyses" WHERE "activityId" = $1 AND status = 'ok'`, [activityId, i]);
  return row?.s ? { ...row.s, id, sport: row.sport } : null;
}

// ── a workout on a route ────────────────────────────────────────────────
export const workoutInput = {
  plannedId: z.string().max(40).optional().describe('A planned workout from get_training_plan, to place its intervals on the route'),
  blocks: z.array(z.strictObject({ minutes: z.number().min(0.25).max(600).optional(), km: z.number().min(0.05).max(300).optional(), hard: z.boolean() }))
    .max(80).optional().describe('Or the workout as blocks in order, such as warm-up, 4 hard blocks with easy ones between, cool-down. Each with minutes or km'),
  easyKmh: z.number().min(3).max(60).optional().describe('Speed of the easy parts; by default from recent activities'),
  hardKmh: z.number().min(3).max(70).optional().describe('Speed of the hard parts; by default a fifth faster than easy'),
};

async function speedsFor(sport, { easyKmh, hardKmh }) {
  const row = await db.queryOne(`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY "distanceKm" / ("durationSeconds" / 3600.0)) AS kmh
    FROM "Activities" WHERE type ~ $1 AND type !~ $2 AND day > now() - interval '180 days' AND "durationSeconds" BETWEEN 1800 AND 14400 AND "distanceKm" > 0`,
  [sport === 'running' ? 'run' : 'cycl|bik|ride', INDOOR.source]);
  const easy = easyKmh ?? (row?.kmh ? row.kmh * 0.95 : sport === 'running' ? 10 : 26);
  return { easy: easy / 3.6, hard: (hardKmh ?? easy * 1.2) / 3.6, easyKmh: round(easy, 1), hardKmh: round(hardKmh ?? easy * 1.2, 1) };
}

async function blocksFrom({ plannedId, blocks }) {
  if (blocks?.length) {
    if (blocks.some((b) => b.minutes == null && b.km == null)) throw explain('Each block needs minutes or km.');
    return blocks;
  }
  if (!plannedId) return null;
  const steps = await stepsAhead(plannedId);
  if (!steps.length) throw explain('That planned workout has no steps here. Give the workout as blocks instead.', 404);
  return blocksOf(steps);
}

const fitText = (fit, stretches) => fit && {
  ...fit, parts: fit.parts.map((p) => {
    const s = p.stretch && stretches.find((x) => Math.abs(x.fromKm * 1000 - p.stretch.from) < 1 && Math.abs(x.toKm * 1000 - p.stretch.to) < 1);
    return { fromKm: p.fromKm, toKm: p.toKm, fits: p.fits, easyBeforeKm: p.easyBeforeKm, on: s ? { road: s.road, inTown: s.inTown, paved: s.paved, clearKm: s.km } : null };
  }),
};
const spans = (stretches) => stretches.map((s) => ({ from: s.fromKm * 1000, to: s.toKm * 1000 }));

// Recorded routes from home that suit a workout: its hard parts on clear stretches.
export async function routesForWorkout({ sport, ...input }, most = 5) {
  const blocks = await blocksFrom(input);
  if (!blocks) throw explain('Give plannedId or blocks.');
  const [speeds, h] = await Promise.all([speedsFor(sport, input), home()]);
  if (!h) throw explain('No routes are known yet.', 404);
  const { rows } = await db.query(`SELECT x."activityId" AS id, x.day::text AS day, x.km::float AS km, x.stretches, x.line, a.name
    FROM "RouteAnalyses" x JOIN "Activities" a ON a.source = x.source AND a.id = x."activityId"
    WHERE x.status = 'ok' AND x.sport = $1 AND x.day > now() - interval '3 years' ORDER BY x.day DESC LIMIT 600`, [sport]);
  const near = (p) => p && metres(h, { lat: p[0], lon: p[1] }) < 1500;
  const found = [];
  for (const r of rows.filter((x) => near(x.line?.[0]) && near(x.line?.at(-1)))) {
    const stretches = r.stretches ?? [], fit = fitWorkout(blocks, spans(stretches), speeds, r.km * 1000);
    const share = fit.hardParts ? fit.fitting / fit.hardParts : 1;
    const score = share - Math.abs(r.km - fit.neededKm) / Math.max(fit.neededKm, 1) * 0.5 - (fit.longEnough ? 0 : 0.3) - fit.extraEasyKm / Math.max(fit.neededKm, 1) * 0.3;
    found.push({ r, fit: fitText(fit, stretches), score, cells: cellsOf(r.line.map(([lat, lon]) => [lat, lon])) });
  }
  found.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const f of found) {
    const same = chosen.some((c) => { let n = 0; for (const x of f.cells) if (c.cells.has(x)) n++; return n / Math.max(f.cells.size, c.cells.size) > 0.7; });
    if (!same) chosen.push(f);
    if (chosen.length >= most) break;
  }
  return { speedsUsed: { easyKmh: speeds.easyKmh, hardKmh: speeds.hardKmh }, neededKm: chosen[0]?.fit.neededKm ?? null,
    routes: chosen.map(({ r, fit }) => ({ activityId: r.id, day: r.day, name: r.name, km: round(r.km, 1), fit })) };
}

// ── routes made by an assistant ─────────────────────────────────────────
export const newRoute = {
  sport: z.enum(['running', 'cycling']),
  name: z.string().trim().min(1).max(60).describe('Short, in the language of the user. Garmin shows it with "AI Coach: " before it'),
  surface: z.enum(['road', 'gravel']).default('road').describe('For cycling: road keeps to paved roads; gravel may use tracks'),
  stretches: z.array(z.strictObject({ id: z.string().max(40), reverse: z.boolean().default(false).describe('Ride or run it the other way') }))
    .max(6).optional().describe('Known stretches from get_route_stretches, in the order to pass them. The route goes from home to each and back home'),
  fromActivity: z.string().max(40).optional().describe('Or the route of a recorded activity, to do again'),
  ...workoutInput,
};

const lineOfStretch = (s, reverse) => { const pts = reverse ? [...s.line].reverse() : s.line; return pts.filter((_, i) => i % 4 === 0 || i === pts.length - 1); };

export async function planRoute(input, by) {
  const { sport, name, surface, stretches = [], fromActivity } = input;
  if (!routingOn()) throw explain('The route planner is not set up on this server.', 503);
  if (!stretches.length && !fromActivity) throw explain('Give stretches or fromActivity.');
  if (stretches.length && fromActivity) throw explain('Give stretches or fromActivity, not both.');
  const blocks = await blocksFrom(input);
  let waypoints, recordedKm = null, profile = sport === 'running' ? PROFILES.run : surface === 'gravel' ? PROFILES.gravel : PROFILES.road;
  if (fromActivity) {
    const row = await db.queryOne(`SELECT line, km::float, known FROM "RouteAnalyses" WHERE "activityId" = $1 AND status = 'ok'`, [fromActivity]);
    if (!row?.line) throw explain('That activity has no route here.', 404);
    if (row.known < 0.8) throw explain('Too much of that route is not on the map to follow it again.', 422);
    recordedKm = row.km;
    waypoints = row.line.filter((_, i) => i % 3 === 0 || i === row.line.length - 1).map(([lat, lon]) => [lat, lon]);
    profile = PROFILES.follow;   // the same roads as then
  } else {
    const h = await home();
    if (!h) throw explain('No routes are known yet, so home is not known either.', 404);
    waypoints = [[h.lat, h.lon]];
    for (const { id, reverse } of stretches) {
      const s = await stretchById(id);
      if (!s) throw explain(`No stretch with id ${id}. Get them from get_route_stretches.`, 404);
      waypoints.push(...lineOfStretch(s, reverse));
    }
    waypoints.push([h.lat, h.lon]);
  }
  let made;
  try {
    made = await route(waypoints, profile);
  } catch (e) {
    throw explain(e instanceof NoMap ? 'There is no map data for part of this route yet.' : e instanceof Unreachable ? 'The route planner cannot be reached right now.' : e.message, 503);
  }
  if (recordedKm && Math.abs(made.metres / 1000 - recordedKm) > Math.max(1, recordedKm * 0.15)) {
    throw explain(`The roads of that route could not be followed closely: it came out ${round(made.metres / 1000, 1)} km instead of ${round(recordedKm, 1)} km.`, 422);
  }
  const r = { line: made.line, segments: made.segments, events: allEvents(made.segments, made.events, made.line), points: null };
  const parts = sections(r, SECTION[sport]), clear = clearStretches(r, LEAST[sport]).map((s) => hideLine(describeStretch(r, s)));
  const speeds = blocks && await speedsFor(sport, input);
  const fit = blocks ? fitText(fitWorkout(blocks, spans(clear), speeds, made.metres), clear) : null;
  const climbM = parts.reduce((n, p) => n + (p.climbM ?? 0), 0);
  const row = await db.queryOne(`INSERT INTO "PlannedRoutes" (name, sport, surface, km, "climbM", line, sections, stretches, plan, fit, "createdBy")
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id::int`,
  [name, sport, sport === 'cycling' ? surface : null, round(made.metres / 1000, 2), climbM, JSON.stringify(sample(made.line, 15).map((p) => [round(p.lat, 6), round(p.lon, 6), round(p.ele, 1)])),
    JSON.stringify(parts), JSON.stringify(clear), JSON.stringify({ stretches, fromActivity: fromActivity ?? null, plannedId: input.plannedId ?? null, blocks: input.blocks ?? null }),
    j(fit && { ...fit, speedsUsed: { easyKmh: speeds.easyKmh, hardKmh: speeds.hardKmh } }), by]);
  return { routeId: row.id, name, sport, km: round(made.metres / 1000, 1), climbM: round(climbM), sections: parts, clearStretches: clear,
    workoutFit: fit && { ...fit, speedsUsed: { easyKmh: speeds.easyKmh, hardKmh: speeds.hardKmh } }, view: viewLink(row.id), status: 'draft' };
}

export const viewLink = (id) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}/#routes/${id}`;

export async function plannedRoute(id, { withLine = false } = {}) {
  const r = await db.queryOne(`SELECT id::int, name, sport, surface, km::float, "climbM"::float AS "climbM", sections, stretches, fit, plan, status, problem, "courseId"::text AS "courseId",
      "createdBy", "createdAt" ${withLine ? ', line' : ''} FROM "PlannedRoutes" WHERE id = $1`, [id]);
  return r;
}
export const listRoutes = async () => (await db.query(`SELECT id::int, name, sport, km::float, status, "createdAt" FROM "PlannedRoutes"
  WHERE status <> 'removed' OR "updatedAt" > now() - interval '7 days' ORDER BY id DESC LIMIT 50`)).rows;

export async function sendRoute(id) {
  return db.tx(async (c) => {
    await c.query('LOCK TABLE "PlannedRoutes" IN SHARE ROW EXCLUSIVE MODE');
    const { rows: [r] } = await c.query('SELECT status FROM "PlannedRoutes" WHERE id = $1', [id]);
    if (!r) throw explain('No route with that id.', 404);
    if (!['draft', 'failed', 'removed'].includes(r.status)) throw explain(r.status === 'in_garmin' ? 'It is in Garmin already.' : 'It is on its way to Garmin.', 409);
    const { rows: [{ n }] } = await c.query(`SELECT count(*)::int AS n FROM "PlannedRoutes" WHERE status IN ('waiting', 'sending', 'in_garmin') AND "updatedAt" >= date_trunc('day', now())`);
    if (n >= MOST_COURSES_PER_DAY) throw explain(`No more than ${MOST_COURSES_PER_DAY} routes a day to Garmin.`, 429);
    await c.query(`UPDATE "PlannedRoutes" SET status = 'waiting', problem = NULL, "updatedAt" = now() WHERE id = $1`, [id]);
    return { routeId: id, status: 'waiting' };
  });
}

export async function removeRoute(id) {
  const r = await db.queryOne('SELECT status, "courseId" FROM "PlannedRoutes" WHERE id = $1', [id]);
  if (!r) throw explain('No route with that id.', 404);
  if (r.status === 'removed') return { routeId: id, status: 'removed' };
  if (r.status === 'sending') throw explain('It is being put in Garmin right now. Try again in a minute.', 409);
  const next = r.courseId && ['in_garmin', 'failed', 'removing'].includes(r.status) ? 'removing' : 'removed';
  await db.query(`UPDATE "PlannedRoutes" SET status = $2, "updatedAt" = now() WHERE id = $1`, [id, next]);
  return { routeId: id, status: next };
}

// ── for the Garmin crawler ──────────────────────────────────────────────
export async function nextCourse() {
  await db.query(`UPDATE "PlannedRoutes" SET status = 'failed', problem = 'No answer from the crawler. Look in Garmin Connect whether it is there.', "updatedAt" = now()
    WHERE status = 'sending' AND "updatedAt" < now() - interval '10 minutes'`);
  const r = await db.queryOne(`UPDATE "PlannedRoutes" SET status = CASE status WHEN 'waiting' THEN 'sending' ELSE status END, "updatedAt" = now()
    WHERE id = (SELECT id FROM "PlannedRoutes" WHERE status IN ('waiting', 'removing') ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id::int, status, name, sport, surface, line, "courseId"::text AS "courseId"`);
  if (!r) return null;
  return r.status === 'removing' ? { command: 'remove_course', id: `route-${r.id}`, courseId: r.courseId }
    : { command: 'add_course', id: `route-${r.id}`, name: `${PREFIX}${r.name}`, sport: r.sport === 'running' ? 'running' : r.surface === 'gravel' ? 'gravel_cycling' : 'road_biking', points: r.line };
}

export async function courseDone(id, { ok, courseId = null, problem = null }) {
  const r = await db.queryOne('SELECT status FROM "PlannedRoutes" WHERE id = $1', [id]);
  if (!r) return;
  const status = r.status === 'removing' ? (ok ? 'removed' : 'in_garmin') : ok ? 'in_garmin' : 'failed';
  await db.query(`UPDATE "PlannedRoutes" SET status = $2, "courseId" = COALESCE($3, "courseId"), problem = $4, "updatedAt" = now() WHERE id = $1`,
    [id, status, courseId, ok ? null : String(problem ?? 'Garmin refused it').slice(0, 300)]);
}

// For the activity page and get_activity_route.
export async function roadsOf(source, id) {
  const x = await db.queryOne(`SELECT status, km::float, known, sections, stretches FROM "RouteAnalyses" WHERE source = $1 AND "activityId" = $2`, [source, id]);
  if (!x) return routingOn() ? { status: 'waiting' } : null;
  if (x.status !== 'ok') return { status: x.status };
  const h = await home();
  return { status: 'ok', km: x.km, knownShare: x.known, sections: x.sections,
    clearStretches: (x.stretches ?? []).map((s) => ({ ...s, fromHome: h && s.line?.[0] ? { km: round(metres(h, { lat: s.line[0][0], lon: s.line[0][1] }) / 1000, 1), direction: direction(bearing(h, { lat: s.line[0][0], lon: s.line[0][1] })) } : null })) };
}
