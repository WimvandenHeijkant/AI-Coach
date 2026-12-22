// Routes on the map: what the roads of an activity were like, and routes an assistant made.
import { useState } from 'react';
import { api, useApi } from './api.js';
import { day, number, words } from './format.js';
import { RouteMap } from './RouteMap.jsx';
import { Section, Tile } from './tiles.jsx';
import { Button, Notice, Table } from './ui.jsx';

const STOPS = [['lights', 'traffic light'], ['giveWay', 'give way'], ['roundabout', 'roundabout'], ['crossing', 'crossing'], ['barrier', 'barrier'], ['turn', 'sharp turn'], ['calming', 'speed bump']];
export const stopsText = (stops = {}) => STOPS.filter(([k]) => stops[k]).map(([k, name]) => `${stops[k]} ${name}${stops[k] > 1 ? 's' : ''}`).join(', ') || 'none';
const speed = (e, sport) => (!e?.speedKmh ? '–' : sport === 'running' || sport === 'walking'
  ? (() => { const s = Math.round(3600 / e.speedKmh); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /km`; })() : `${number(e.speedKmh, 1)} km/h`);
const where = (s) => [s.inTown == null ? null : s.inTown ? 'in town' : 'outside town', s.surface && s.surface !== 'paved' ? s.surface : null, s.traffic && s.traffic !== 'quiet' ? `${s.traffic} traffic` : null, s.cycleLane && 'cycle lane'].filter(Boolean).join(' · ');

export function RoadSections({ sections, sport }) {
  const columns = [
    { label: 'Km', right: true, render: (s) => `${number(s.fromKm, 1)}–${number(s.toKm, 1)}` },
    { label: 'Road', render: (s) => <><span className="font-medium">{s.road ? words(s.road) : 'Not on the map'}</span><span className="block text-xs text-text-muted">{where(s)}</span></> },
    { label: 'Stops', render: (s) => <span className="text-xs">{stopsText(s.stops)}</span> },
    { label: 'Longest clear', right: true, render: (s) => `${number(s.longestClearKm, 1)} km` },
    { label: 'Climb', right: true, render: (s) => (s.climbM ? `${number(s.climbM)} m` : '–') },
    ...(sections.some((s) => s.effort) ? [{ label: sport === 'running' || sport === 'walking' ? 'Pace' : 'Speed', right: true, render: (s) => speed(s.effort, sport) },
      { label: 'Heart rate', right: true, render: (s) => (s.effort?.heartRate ? `${number(s.effort.heartRate)} bpm` : '–') }] : []),
  ];
  return <Table columns={columns} rows={sections} rowKey={(s) => s.fromKm} />;
}

// Under the map of an activity.
export function ActivityRoads({ source, id, sport }) {
  const { data } = useApi(`data/activity/${encodeURIComponent(source)}/${encodeURIComponent(id)}/roads`);
  if (!data || data.status === 'off') return null;
  const note = { waiting: 'This route is laid on the map in the background, within a few minutes.', no_map: 'There is no map data for this area yet.', failed: 'This route could not be read.' }[data.status];
  if (data.status === 'no_track') return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Roads</h2>
      {note ? <p className="text-sm text-text-muted">{note}</p> : <>
        <p className="text-sm text-text-muted">From OpenStreetMap, on a route planner on this server.
          {data.clearStretches.length > 0 && ` Clear stretches, without stops: ${data.clearStretches.map((s) => `km ${number(s.fromKm, 1)}–${number(s.toKm, 1)}`).join(', ')}.`}</p>
        <RoadSections sections={data.sections} sport={sport} />
      </>}
    </section>
  );
}

const STATUS = { draft: 'Only in AI Coach', waiting: 'On its way to Garmin', sending: 'On its way to Garmin', in_garmin: 'In Garmin, under Courses', failed: 'Not in Garmin', removing: 'Being taken out of Garmin', removed: 'Taken out of Garmin' };

export default function RoutesPage({ path }) {
  return path[0] ? <RoutePage id={path[0]} /> : <RouteList />;
}

function RouteList() {
  const { data, error } = useApi('data/routes');
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : null;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Routes</h1>
      {!data.on && <Notice>The route planner is not set up on this server.</Notice>}
      <p className="text-sm text-text-muted">Routes your AI assistant made. Ask it for a route for a workout: it knows the stretches you ride and run.</p>
      <Table columns={[
        { label: 'Name', render: (r) => r.name },
        { label: 'Sport', render: (r) => words(r.sport) },
        { label: 'Km', right: true, render: (r) => number(r.km, 1) },
        { label: 'Status', render: (r) => STATUS[r.status] },
        { label: 'Made', right: true, render: (r) => day(r.createdAt.slice(0, 10)) },
      ]} rows={data.routes} rowKey={(r) => r.id} onOpen={(r) => { window.location.hash = `routes/${r.id}`; }} empty="No routes yet." />
    </div>
  );
}

function RoutePage({ id }) {
  const { data: r, error, reload } = useApi(`data/routes/${encodeURIComponent(id)}`, 15000);
  const [problem, setProblem] = useState(null);
  if (!r) return error ? <Notice tone="danger">{error}</Notice> : null;
  const act = async (what) => { try { await api(`data/routes/${r.id}/${what}`, { method: 'POST' }); setProblem(null); await reload(); } catch (e) { setProblem(e.message); } };
  const fit = r.fit;
  return (
    <div className="space-y-6">
      <a href="#routes" className="text-sm font-medium text-primary dark:text-info hover:underline">‹ Routes</a>
      <div><h1 className="text-2xl font-bold break-words">{r.name}</h1>
        <p className="text-sm text-text-muted">{words(r.sport)}{r.surface && r.sport === 'cycling' ? `, ${r.surface}` : ''} · made by {r.createdBy}, {day(r.createdAt.slice(0, 10))}</p></div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Tile label="Distance" value={`${number(r.km, 1)} km`} />
        <Tile label="Climb" value={`${number(r.climbM ?? 0)} m`} />
        <Tile label="Clear stretches" value={`${r.stretches?.length ?? 0}`}>{r.stretches?.length ? `longest ${number(Math.max(...r.stretches.map((s) => s.km)), 1)} km` : null}</Tile>
        <Tile label="Garmin" value={STATUS[r.status]}>{r.problem}</Tile>
      </div>
      <p className="flex flex-wrap gap-3">
        {['draft', 'failed', 'removed'].includes(r.status) && <Button variant="primary" onClick={() => act('garmin')}>Put in Garmin</Button>}
        {['in_garmin', 'failed'].includes(r.status) && <Button onClick={() => act('remove')}>Take out of Garmin</Button>}
        {problem && <span className="text-sm text-danger">{problem}</span>}
      </p>
      <Section title="Map"><RouteMap route={r.line.map(([lat, lon]) => [lat, lon])} /></Section>
      {fit && (
        <Section title="The workout on this route" hint={`At ${number(fit.speedsUsed?.easyKmh, 1)} km/h easy and ${number(fit.speedsUsed?.hardKmh, 1)} km/h hard: ${fit.fitting} of ${fit.hardParts} hard parts on a clear stretch. The workout needs ${number(fit.neededKm, 1)} km${fit.longEnough ? '' : ', more than the route'}.`}>
          <ul className="text-sm space-y-1">{fit.parts.map((p, i) => (
            <li key={i}><span className={p.fits ? 'text-success' : 'text-danger'}>{p.fits ? '✓' : '✗'}</span> Hard part {i + 1}: km {number(p.fromKm, 1)}–{number(p.toKm, 1)}
              {p.on ? ` on ${words(p.on.road ?? 'road').toLowerCase()}, ${p.on.inTown ? 'in town' : 'outside town'}` : ' with stops'}{p.easyBeforeKm ? ` (first ${number(p.easyBeforeKm, 1)} km easy)` : ''}</li>))}</ul>
        </Section>
      )}
      <section className="space-y-3"><h2 className="text-xl font-bold">Roads</h2><RoadSections sections={r.sections} sport={r.sport} /></section>
    </div>
  );
}
