// One activity: the route, heart rate and the rest over time, laps, zones and what was planned.
import { useEffect, useState } from 'react';
import { useApi } from './api.js';
import { LineChart } from './charts.jsx';
import { CoachAbout } from './Coach.jsx';
import { CountsAs } from './CountsAs.jsx';
import { RecordsDialog } from './DataPages.jsx';
import { day, duration, number, words } from './format.js';
import { Icon, sportColor, sportIcon } from './icons.jsx';
import { RouteMap } from './RouteMap.jsx';
import { ActivityRoads } from './Routes.jsx';
import { Section, Tile } from './tiles.jsx';
import { Button, Notice, Table } from './ui.jsx';
import { DoneMark, workText } from './visuals.jsx';

const clock = (seconds) => { const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const onFoot = (sport) => ['running', 'walking'].includes(sport);
// metres per second as a runner, a swimmer or a cyclist reads it
const speedText = (v, sport) => (!(v > 0.2) ? '–' : onFoot(sport) ? `${clock(1000 / v)} /km` : sport === 'swimming' ? `${clock(100 / v)} /100m` : `${number(v * 3.6, 1)} km/h`);
const speedName = (sport) => (onFoot(sport) || sport === 'swimming' ? 'Pace' : 'Speed');

export default function ActivityPage({ source, id }) {
  const { data: d, error, reload } = useApi(`data/activity/${encodeURIComponent(source)}/${encodeURIComponent(id)}`);
  const [raw, setRaw] = useState(false), [at, setAt] = useState(null);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  if (!d) return error ? <Notice tone="danger">{error}</Notice> : null;
  const a = d.activity, x = d.details, speed = a.seconds > 0 ? (a.km * 1000) / a.seconds : null, moves = a.km > 0.1;
  const facts = [
    moves && ['Distance', `${number(a.km, 2)} km`], ['Duration', duration(a.seconds)], moves && [speedName(a.sport), speedText(speed, a.sport)],
    a.heartRate && ['Heart rate', `${number(a.heartRate)} bpm`, `Maximum ${number(a.maxHeartRate)}`], a.averagePower > 0 && ['Power', `${number(a.averagePower)} W`, [a.normalizedPower && `Normalized ${number(a.normalizedPower)} W`, d.meter?.percent && `corrected ${d.meter.percent > 0 ? '+' : ''}${number(d.meter.percent)}%`].filter(Boolean).join(', ')],
    a.load >= 1 && ['Load', number(a.load), d.benefit && `Benefit: ${words(d.benefit).toLowerCase()}`], a.climb > 0 && ['Climb', `${number(a.climb)} m`],
    (x.averageRunCadence ?? x.averageBikeCadence) && ['Cadence', number(x.averageRunCadence ?? x.averageBikeCadence), x.strideLength && `Stride ${number(x.strideLength / 100, 2)} m`],
    x.groundContactTime && ['Ground contact', `${number(x.groundContactTime)} ms`], a.calories && ['Calories', number(a.calories)],
    d.weather && ['Weather', `${number(d.weather.temperature)} °C`, [d.weather.sky, d.weather.feelsLike !== d.weather.temperature && `feels like ${number(d.weather.feelsLike)} °C`].filter(Boolean).join(', ')],
  ].filter(Boolean);
  return (
    <div className="space-y-6">
      <a href="#activities" className="text-sm font-medium text-primary dark:text-info hover:underline">‹ Activities</a>
      <div className="flex flex-wrap items-center gap-4">
        <span className="w-12 h-12 rounded-full bg-surface-raised grid place-items-center shrink-0"><Icon name={sportIcon(a.sport)} color={sportColor(a.sport)} className="w-7 h-7" /></span>
        <div className="min-w-0 flex-1"><h1 className="text-2xl font-bold break-words">{a.name ?? 'Activity'}</h1><p className="text-sm text-text-muted">{words(a.type)} · {day(a.day)}{a.startTime && `, ${a.startTime.slice(11, 16)}`}</p></div>
        <span className="text-sm w-full sm:w-auto">Counts as <CountsAs activity={a} onChanged={reload} /></span>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <CoachAbout id={a.id} />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">{facts.map(([label, value, note]) => <Tile key={label} label={label} value={value}>{note}</Tile>)}</div>
      {(d.plan || d.route.length > 1) && <div className={`grid gap-4 ${d.plan && d.route.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {d.route.length > 1 && <Section title="Route" className="space-y-3"><RouteMap route={d.route} at={at != null ? d.series[at]?.at : null} /></Section>}
        {d.plan && <Plan plan={d.plan} seconds={a.seconds} sport={a.sport} />}
      </div>}
      <Charts {...d} sport={a.sport} onActive={setAt} />
      <div className="grid lg:grid-cols-2 gap-4">
        <Zones title="Heart rate zones" hint="As Garmin has them" zones={d.zones} unit="bpm" />
        <Zones title="Zones of your test" hint={d.test && `${d.test.title}, ${day(d.test.day)}`} zones={d.test?.zones} unit="bpm" />
        <Zones title="Power zones" hint={d.meter?.percent ? 'Counted again with the corrected power' : undefined} zones={d.powerZones.filter((z) => z.seconds > 0).length ? d.powerZones : []} unit="W" />
      </div>
      {d.route.length > 1 && <ActivityRoads source={a.source} id={a.id} sport={a.sport} />}
      {d.laps.length > 1 && <section className="space-y-3"><h2 className="text-xl font-bold">Laps</h2><Laps laps={d.laps} sport={a.sport} /></section>}
      <p className="flex flex-wrap items-center gap-3"><Button onClick={() => setRaw(true)}>Everything Garmin sent</Button>{d.file && <a className="text-sm text-primary dark:text-info hover:underline" href={`api/data/files/${a.source}/${encodeURIComponent(a.id)}`}>Download original recording</a>}</p>
      {raw && <RecordsDialog title={a.name ?? 'Activity'} source={a.source} id={a.id} onClose={() => setRaw(false)} />}
    </div>
  );
}

// ── planned ──────────────────────────────────────────────────────────────
const STEPS = { warmup: 'Warm-up', cooldown: 'Cool-down', interval: 'Work', active: 'Work', rest: 'Rest', recovery: 'Recovery' };
const pair = ([low, high], show = number) => (low === high ? show(low) : `${show(low)}–${show(high)}`);
function Step({ step: s, sport }) {
  if (s.steps) return <li><span className="font-medium">{s.repeat} ×</span><ul className="border-l-2 border-border pl-3 mt-1 space-y-1">{s.steps.map((c, i) => <Step key={i} step={c} sport={sport} />)}</ul></li>;
  const name = STEPS[s.kind] ?? (words(s.kind) || 'Step');
  const target = [s.heartRate && `${pair(s.heartRate)} bpm`, s.watts && `${pair(s.watts)} W`, s.speed && (onFoot(sport) ? `${clock(1000 / s.speed[1])}–${clock(1000 / s.speed[0])} /km` : `${pair(s.speed, (v) => number(v * 3.6, 1))} km/h`), s.cadence && `cadence ${pair(s.cadence)}`].filter(Boolean).join(' · ');
  return <li className="flex gap-3"><span className="w-20 shrink-0">{name}</span><span className="w-16 shrink-0 tabular-nums">{s.seconds ? clock(s.seconds) : s.metres ? `${number(s.metres / 1000, 1)} km` : 'open'}</span><span className="text-text-muted min-w-0">{[target, s.note && !/^(warm ?up|active|cool ?down|rest|recovery)$/i.test(s.note) && s.note].filter(Boolean).join(' · ')}</span></li>;
}
// Every planned step next to what was done.
const DID = { on_target: ['✓', 'On target', 'text-success'], done: ['✓', 'Done', 'text-success'], easy: ['↓', 'Easier', 'text-info'], hard: ['↑', 'Harder', 'text-warning'], short: ['◔', 'Too short', 'text-warning'], missing: ['✗', 'Not done', 'text-danger'] };
function Execution({ rows, work, sport }) {
  const show = (metric, v) => (v == null ? '–' : metric === 'speed' ? speedText(v, sport) : `${number(v)} ${metric === 'power' ? 'W' : 'bpm'}`);
  const target = (r) => (!r.metric ? '–' : r.metric === 'speed' && onFoot(sport) ? `${clock(1000 / r.high)}–${clock(1000 / r.low)}` : r.metric === 'speed' ? pair([r.low, r.high], (v) => number(v * 3.6, 1)) : pair([r.low, r.high]));
  return (
    <div className="space-y-2">
      {work.planned > 0 && <p className="text-sm font-medium">{workText(work)}</p>}
      <div className="overflow-auto max-h-96"><table className="w-full text-sm tabular-nums">
        <thead><tr className="text-left text-text-muted text-xs">{['Step', 'Planned', 'Done', 'Target', 'Average', ''].map((h, i) => <th key={i} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{rows.map((r, i) => { const [icon, label, tone] = DID[r.verdict]; return (
          <tr key={i}><td className="py-1.5 pr-3">{STEPS[r.kind] ?? (words(r.kind) || 'Step')}</td><td className="pr-3">{r.seconds ? clock(r.seconds) : `${number(r.metres / 1000, 2)} km`}</td><td className="pr-3">{r.didSeconds == null ? '–' : clock(r.didSeconds)}</td>
            <td className="pr-3 whitespace-nowrap">{target(r)}</td><td className="pr-3 whitespace-nowrap">{r.metric ? show(r.metric, r.did) : '–'}</td><td className="whitespace-nowrap"><span className={`font-bold ${tone}`} aria-hidden="true">{icon}</span> <span className="sr-only sm:not-sr-only">{label}</span></td></tr>); })}</tbody>
      </table></div>
    </div>
  );
}
function Plan({ plan: p, seconds, sport }) {
  const t = p.target, total = t && t.below + t.within + t.above;
  return (
    <Section title="Planned" className="space-y-3">
      <p className="font-medium">{p.name}</p>
      {p.share && <p className="flex items-center gap-2"><DoneMark share={p.share} className="w-5! h-5!" /><span><span className="text-2xl font-semibold">{number(p.share * 100)}%</span> <span className="text-sm text-text-muted">of the planned time: {duration(seconds)} of {duration(p.plannedSeconds)}</span></span></p>}
      {total > 0 && <div className="text-sm">
        <p>{number((100 * t.within) / total)}% of the time at the target of {t.low}–{t.high} bpm</p>
        <div aria-hidden="true" className="flex gap-0.5 h-2.5 my-2 rounded-full overflow-hidden">{[['below', 'var(--chart-neutral)'], ['within', 'var(--mark-good)'], ['above', 'var(--effort-high)']].map(([k, color]) => t[k] > 0 && <span key={k} style={{ flex: t[k], background: color }} />)}</div>
        <p className="text-xs text-text-muted">{duration(t.below)} below, {duration(t.within)} within, {duration(t.above)} above. Warm-up and cool-down count as well.</p>
      </div>}
      {p.note && <p className="text-sm italic">{p.note}</p>}
      {p.execution ? <Execution {...p.execution} sport={sport} /> : p.steps.length > 0 && <ul className="text-sm space-y-1.5">{p.steps.map((s, i) => <Step key={i} step={s} sport={sport} />)}</ul>}
      {!p.linked && p.steps.length > 3 && <p className="text-xs text-text-muted">Not started as a workout on your watch, so the steps cannot be checked one by one.</p>}
    </Section>
  );
}

// ── over time ────────────────────────────────────────────────────────────
const tickEvery = (seconds) => [300, 600, 900, 1800, 3600, 7200].find((s) => seconds / s <= 8) ?? 14400;
function Charts({ series, sport, test, onActive }) {
  if (series.length < 2) return null;
  const every = tickEvery(series.at(-1).t);
  const limits = (test?.thresholds ?? []).filter((t) => t.heartRate != null).map((t) => ({ id: t.name, label: `${words(t.name)} threshold of your test`, color: t.name === 'aerobic' ? 'var(--chart-1)' : 'var(--effort-anaerobic)', dash: true, value: t.heartRate }));
  const charts = [
    { key: 'heartRate', title: 'Heart rate', color: 'var(--mark-bad)', unit: ' bpm', limits }, { key: 'speed', title: speedName(sport), color: 'var(--chart-1)', digits: 1, format: (v) => speedText(v, sport), axis: (v) => speedText(v, sport).split(' ')[0] },
    { key: 'power', title: 'Power', color: 'var(--effort-anaerobic)', unit: ' W', zero: true }, { key: 'elevation', title: 'Elevation', color: 'var(--chart-3)', unit: ' m' }, { key: 'cadence', title: 'Cadence', color: 'var(--chart-2)', unit: '' },
  ].filter((c) => series.filter((r) => r[c.key] > 0 || (c.key === 'elevation' && r[c.key] != null)).length > series.length / 10);
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      {charts.map(({ key, title, color, limits: extra = [], ...rest }) => (
        <Section key={key} title={key === 'speed' ? `${title}, ${speedText(1, sport).split(' ')[1].replace(/^\//, 'per ')}` : title} className={key === 'heartRate' && charts.length % 2 ? 'lg:col-span-2' : ''}>
          <LineChart label={`${title} over time`} {...rest} onActive={onActive} lines={[{ id: key, label: title, color }, ...extra]}
            data={series.map((r, i) => ({ key: r.t, label: i && Math.floor(r.t / every) !== Math.floor(series[i - 1].t / every) ? clock(Math.floor(r.t / every) * every) : '', title: `${clock(r.t)}${r.km ? ` · ${number(r.km, 2)} km` : ''}`,
              values: { [key]: key === 'speed' && !(r.speed > 0.2) ? null : r[key], ...Object.fromEntries(extra.map((l) => [l.id, l.value])) } }))} />
        </Section>
      ))}
    </div>
  );
}

function Zones({ title, hint, zones = [], unit }) {
  const total = zones.reduce((n, z) => n + z.seconds, 0);
  if (!(total > 0)) return null;
  return (
    <Section title={title} hint={hint}>
      <div className="space-y-2 text-sm mt-3">{zones.map((z, i) => ({ ...z, high: z.high ?? (zones[i + 1] ? zones[i + 1].low - 1 : null) })).reverse().map((z) => (
        <div key={z.name} className="flex items-center gap-3 tabular-nums">
          <span className="w-32 shrink-0"><span className="block truncate" title={z.name}>{z.name}</span><span className="text-xs text-text-muted">{z.high ? `${number(z.low)}–${number(z.high)}` : `from ${number(z.low)}`} {unit}</span></span>
          <span className="flex-1 h-3 rounded bg-surface-raised overflow-hidden" aria-hidden="true"><span className="block h-full rounded" style={{ width: `${(100 * z.seconds) / total}%`, background: 'var(--chart-1)' }} /></span>
          <span className="w-24 text-right">{clock(z.seconds)} <span className="text-text-muted">{number((100 * z.seconds) / total)}%</span></span>
        </div>))}
      </div>
    </Section>
  );
}

const Laps = ({ laps, sport }) => (
  <Table rows={laps} rowKey={(l) => l.n} empty="No laps." columns={[
    { label: 'Lap', render: (l) => l.n }, { label: 'Time', right: true, render: (l) => clock(l.seconds) },
    laps.some((l) => l.metres > 0) && { label: 'Distance', right: true, render: (l) => (l.metres > 0 ? `${number(l.metres / 1000, 2)} km` : '–') }, laps.some((l) => l.speed > 0.2) && { label: speedName(sport), right: true, render: (l) => speedText(l.speed, sport) },
    { label: 'Heart rate', right: true, render: (l) => number(l.heartRate) }, { label: 'Maximum', right: true, render: (l) => number(l.maxHeartRate) },
    laps.some((l) => l.power > 0) && { label: 'Power', right: true, render: (l) => `${number(l.power)} W` }, laps.some((l) => l.cadence > 0) && { label: 'Cadence', right: true, render: (l) => number(l.cadence) }, laps.some((l) => l.climb > 0) && { label: 'Climb', right: true, render: (l) => `${number(l.climb)} m` },
  ].filter(Boolean)} />
);
