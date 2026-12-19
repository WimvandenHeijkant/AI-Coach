// Reference points next to what the watch measures: professional tests, power meters and sensors.
import { Fragment, useState } from 'react';
import { api, useApi } from './api.js';
import { day, number, words } from './format.js';
import { Section } from './tiles.jsx';
import { Badge, Button, Field, inputStyle, Modal, Notice, Table } from './ui.jsx';

const link = 'text-primary dark:text-info hover:underline';
const SPORTS = ['running', 'cycling', 'other'], KINDS = { lactate: 'Lactate test', vo2max: 'VO₂ max test', ftp: 'FTP test', other: 'Other test' };
const limits = (low, high) => (low == null && high == null ? '–' : low == null ? `to ${number(high)}` : high == null ? `from ${number(low)}` : `${number(low)}–${number(high)}`);
const load = (v, unit) => (v == null ? '–' : `${number(v, unit === 'W' ? 0 : 1)} ${unit}`);
const loads = (low, high, unit) => (low == null && high == null ? '–' : `${low == null ? 'to ' : high == null ? 'from ' : ''}${[low, high].filter((v) => v != null).map((v) => number(v, unit === 'W' ? 0 : 1)).join('–')} ${unit}`);

export default function MeasurementsPage() {
  const [poll, setPoll] = useState(undefined), { data, error, reload } = useApi('measurements', poll);
  const reading = data?.tests.some((t) => t.status === 'reading');
  if (data && Boolean(poll) !== reading) setPoll(reading ? 2500 : undefined);   // look often while a report is read
  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Measurements</h1>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <><Tests {...data} reload={reload} /><Meters meters={data.meters} reload={reload} /><Sensors sensors={data.sensors} /></>}
    </div>
  );
}

// ── tests ────────────────────────────────────────────────────────────────
function Tests({ tests, garmin, connected, reload }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(null), [editing, setEditing] = useState(null);
  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    if (file.size > 20 * 1024 ** 2) { setError('This file is larger than 20 MB.'); return; }
    setBusy(true);
    try {
      const res = await fetch(`api/measurements/tests?${new URLSearchParams({ name: file.name })}`, { method: 'POST', headers: { 'X-Requested-With': 'ai-coach', 'Content-Type': 'application/pdf' }, body: file });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'The file could not be uploaded.');
      await reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl font-bold">Professional tests</h2><p className="text-sm text-text-muted max-w-prose">Upload the PDF of a test, such as a lactate test. Claude reads the values, you check them. After that the coach and the activity pages use them next to Garmin's zones.</p></div>
        <label className={`px-3 py-1.5 rounded text-sm font-medium bg-primary hover:bg-primary-hover text-white cursor-pointer focus-within:outline-2 outline-offset-2 ${busy ? 'opacity-50' : ''}`}>{busy ? 'Uploading…' : 'Upload a PDF'}<input type="file" accept="application/pdf" className="sr-only" disabled={busy} onChange={upload} /></label>
      </div>
      <p className="text-xs text-text-muted max-w-prose">{connected ? 'The whole PDF goes to Anthropic to be read, with what is in it, such as your name and date of birth. Those are not stored in the result.' : <>To have it read, <button type="button" className={link} onClick={() => window.dispatchEvent(new Event('coach-settings'))}>enter a Claude API key</button>. Without one you fill in the values yourself.</>}</p>
      {error && <Notice tone="danger">{error}</Notice>}
      {tests.map((t) => <Test key={t.id} test={t} garmin={garmin[t.result?.sport]} connected={connected} reload={reload} onEdit={() => setEditing(t)} />)}
      {editing && <TestDialog test={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </section>
  );
}

function Test({ test: t, garmin, connected, reload, onEdit }) {
  const r = t.result, [error, setError] = useState(null);
  const act = async (path, method) => { setError(null); try { await api(`measurements/tests/${t.id}${path}`, { method }); await reload(); } catch (e) { setError(e.message); } };
  const remove = () => { if (window.confirm(`Delete "${r?.title ?? t.fileName}" and its PDF?`)) act('', 'DELETE'); };
  return (
    <Section title={<span className="flex flex-wrap items-center gap-3">{r?.title ?? t.fileName}{t.status === 'review' && <Badge tone="warning">Check the values</Badge>}{t.status === 'reading' && <Badge tone="info">Being read…</Badge>}</span>}
      hint={[t.day ? day(t.day) : t.status !== 'reading' && 'Date not known yet', r && `${KINDS[r.kind]}, ${r.sport}`, r?.provider].filter(Boolean).join(' · ') || t.fileName}>
      {(error || t.problem) && <Notice tone="warning" className="mb-3">{error ?? t.problem}</Notice>}
      {t.status === 'review' && r?.uncertain.length > 0 && <Notice className="mb-3">To check: {r.uncertain.join(' ')}</Notice>}
      {r && <div className="space-y-4">
        {r.summary && <p className="text-sm max-w-prose">{r.summary}</p>}
        <div className="grid lg:grid-cols-2 gap-6">
          <Compared result={r} garmin={garmin} />
          {r.steps.some((s) => s.lactate != null) && <Curve result={r} />}
        </div>
        {r.zones.length > 0 && <div className="overflow-x-auto"><table className="text-sm w-full max-w-2xl tabular-nums"><thead><tr className="text-text-muted text-left"><th className="py-1 font-medium">Zone of the test</th><th className="font-medium">Heart rate</th>{r.loadUnit !== 'none' && <th className="font-medium">{r.loadUnit === 'W' ? 'Power' : 'Speed'}</th>}</tr></thead>
          <tbody className="divide-y divide-border">{r.zones.map((z, i) => <tr key={i}><td className="py-1.5 pr-3">{z.name}</td><td>{limits(z.heartRateLow, z.heartRateHigh)}</td>{r.loadUnit !== 'none' && <td>{loads(z.loadLow, z.loadHigh, r.loadUnit)}</td>}</tr>)}</tbody></table></div>}
      </div>}
      {t.status !== 'reading' && <p className="flex flex-wrap gap-2 mt-4">
        <Button variant={t.status === 'review' ? 'primary' : 'subtle'} onClick={onEdit}>{t.status === 'review' ? 'Check and save' : 'Edit'}</Button>
        {connected && t.status === 'review' && <Button onClick={() => act('/read', 'POST')}>Read again</Button>}
        <a className={`self-center text-sm px-2 ${link}`} href={`api/measurements/tests/${t.id}/file`}>PDF</a><Button variant="danger" onClick={remove}>Delete</Button></p>}
    </Section>
  );
}

// The test next to what Garmin works with now.
function Compared({ result: r, garmin: g }) {
  const of = (name) => r.thresholds.find((t) => t.name === name), low = of('aerobic'), high = of('anaerobic');
  const rows = [
    low && ['Aerobic threshold', `${number(low.heartRate)} bpm`, load(low.load, r.loadUnit), null], high && ['Anaerobic threshold', `${number(high.heartRate)} bpm`, load(high.load, r.loadUnit), g?.thresholdHeartRate && [`${number(g.thresholdHeartRate)} bpm`, high.heartRate && g.thresholdHeartRate - high.heartRate]],
    r.maxHeartRate != null && ['Maximum heart rate', `${number(r.maxHeartRate)} bpm`, null, g?.maxHeartRate && [`${number(g.maxHeartRate)} bpm`, g.maxHeartRate - r.maxHeartRate]],
    r.vo2max != null && ['VO₂ max', number(r.vo2max, 1), null, g?.vo2max && [number(g.vo2max), Math.round(g.vo2max - r.vo2max)]], r.weightKg != null && ['Weight', `${number(r.weightKg, 1)} kg`, null, null],
  ].filter(Boolean);
  if (!rows.length) return null;
  return (
    <div><table className="w-full text-sm tabular-nums"><thead><tr className="text-left text-text-muted"><th className="py-1 font-medium" /><th className="font-medium">Test</th><th className="font-medium">Garmin now</th></tr></thead>
      <tbody className="divide-y divide-border">{rows.map(([label, value, extra, garmin]) => <tr key={label}><td className="py-2 pr-3">{label}</td><td><strong>{value}</strong>{extra && extra !== '–' && <span className="text-text-muted"> · {extra}</span>}</td>
        <td>{garmin ? <>{garmin[0]}{garmin[1] ? <span className="text-text-muted"> ({garmin[1] > 0 ? '+' : ''}{number(garmin[1])})</span> : null}</> : <span className="text-text-muted">–</span>}</td></tr>)}</tbody></table></div>
  );
}

// Lactate against the load of each step.
function Curve({ result: r }) {
  const steps = r.steps.filter((s) => s.lactate != null).toSorted((a, b) => a.load - b.load), W = 420, H = 190, L = 34, B = 34;
  if (steps.length < 2) return null;
  const [lo, hi] = [steps[0].load, steps.at(-1).load], top = Math.max(4, Math.ceil(Math.max(...steps.map((s) => s.lactate)) / 2) * 2);
  const x = (v) => L + 10 + ((v - lo) / (hi - lo || 1)) * (W - L - 24), y = (v) => 10 + (1 - v / top) * (H - B - 10), digits = r.loadUnit === 'W' ? 0 : 1;
  const marks = r.thresholds.filter((t) => t.load >= lo && t.load <= hi);
  return (
    <figure><figcaption className="text-sm text-text-muted mb-1">Lactate (mmol/l) at each step{r.loadUnit !== 'none' && `, in ${r.loadUnit}`}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-lg" role="img" aria-label={`Lactate per step: ${steps.map((s) => `${number(s.load, digits)}: ${number(s.lactate, 1)}`).join(', ')}`}>
        {[0, top / 2, top].map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--ia-border)" /><text x={L - 6} y={y(v) + 4} textAnchor="end" className="fill-text-muted text-[11px]">{number(v)}</text></g>)}
        {marks.map((t) => <g key={t.name}><line x1={x(t.load)} x2={x(t.load)} y1="10" y2={y(0)} stroke="var(--ia-text-muted)" strokeDasharray="4 3" /><text x={x(t.load)} y={H - 4} textAnchor="middle" className="fill-text-muted text-[11px]">{words(t.name)}</text></g>)}
        <polyline points={steps.map((s) => `${x(s.load)},${y(s.lactate)}`).join(' ')} fill="none" stroke="var(--chart-1)" strokeWidth="2" strokeLinejoin="round" />
        {steps.map((s, i) => <g key={i}><circle cx={x(s.load)} cy={y(s.lactate)} r="4.5" fill="var(--chart-1)" stroke="var(--ia-surface)" strokeWidth="2"><title>{`${load(s.load, r.loadUnit)}: ${number(s.lactate, 1)} mmol/l${s.heartRate ? `, ${number(s.heartRate)} bpm` : ''}`}</title></circle>
          <text x={x(s.load)} y={H - 18} textAnchor="middle" className="fill-text-muted text-[11px]">{number(s.load, digits)}</text></g>)}
      </svg>
      <details className="text-xs mt-1"><summary className="text-text-muted cursor-pointer">Show as table</summary><table className="mt-2 tabular-nums"><tbody>{steps.map((s, i) => <tr key={i} className="border-t border-border"><td className="py-1 pr-4">{load(s.load, r.loadUnit)}</td><td className="pr-4">{s.heartRate ? `${number(s.heartRate)} bpm` : '–'}</td><td>{number(s.lactate, 1)} mmol/l</td></tr>)}</tbody></table></details>
    </figure>
  );
}

const EMPTY = { title: '', day: null, kind: 'lactate', sport: 'running', provider: null, loadUnit: 'km/h', thresholds: [], maxHeartRate: null, vo2max: null, weightKg: null, zones: [], steps: [], summary: '', uncertain: [] };
function TestDialog({ test, onClose, onSaved }) {
  const [r, setR] = useState(() => { const old = test.result ?? EMPTY; return { ...old, day: test.day, thresholds: ['aerobic', 'anaerobic'].map((name) => old.thresholds.find((t) => t.name === name) ?? { name, heartRate: null, load: null, lactate: null }) }; });
  const [error, setError] = useState(null), [busy, setBusy] = useState(false);
  const set = (change) => setR({ ...r, ...change }), setRow = (list, i, change) => set({ [list]: r[list].map((row, n) => (n === i ? { ...row, ...change } : row)) });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { thresholds, steps, ...rest } = r;
    try {
      await api(`measurements/tests/${test.id}`, { method: 'PUT', body: { ...rest, uncertain: [], thresholds: thresholds.filter((t) => t.heartRate != null || t.load != null), steps: steps.filter((s) => s.load != null) } });
      onSaved();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  const cell = (list, i, key, label) => <td className="pr-2 py-1"><input type="number" step="any" aria-label={label} className={`${inputStyle} min-w-20`} value={r[list][i][key] ?? ''} onChange={(e) => setRow(list, i, { [key]: e.target.value === '' ? null : Number(e.target.value) })} /></td>;
  const rows = (list, title, columns, fresh) => (
    <fieldset><legend className="text-sm font-medium mb-1">{title}</legend>
      {r[list].length > 0 && <div className="overflow-x-auto"><table className="text-sm w-full"><thead><tr className="text-left text-xs text-text-muted">{columns.map(([, label]) => <th key={label} className="font-medium">{label}</th>)}<th /></tr></thead><tbody>{r[list].map((row, i) => <tr key={i}>
        {columns.map(([key, label]) => (key === 'name' ? <td key={key} className="pr-2 py-1">{list === 'thresholds' ? words(row.name) : <input aria-label={label} className={`${inputStyle} min-w-28`} value={row.name} onChange={(e) => setRow(list, i, { name: e.target.value })} />}</td> : <Fragment key={key}>{cell(list, i, key, `${title} ${i + 1}: ${label}`)}</Fragment>))}
        <td>{fresh && <button type="button" aria-label={`Remove row ${i + 1}`} className="px-2 text-text-muted hover:text-danger" onClick={() => set({ [list]: r[list].filter((_, n) => n !== i) })}>×</button>}</td></tr>)}</tbody></table></div>}
      {fresh && <button type="button" className={`text-sm ${link}`} onClick={() => set({ [list]: [...r[list], fresh] })}>Add a row</button>}
    </fieldset>
  );
  const single = (key, label) => <Field label={label}><input type="number" step="any" className={inputStyle} value={r[key] ?? ''} onChange={(e) => set({ [key]: e.target.value === '' ? null : Number(e.target.value) })} /></Field>;
  const pick = (key, label, options) => <Field label={label}><select className={inputStyle} value={r[key]} onChange={(e) => set({ [key]: e.target.value })}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select></Field>;
  const unit = r.loadUnit === 'none' ? 'Load' : r.loadUnit;
  return (
    <Modal title="Check the test" onClose={onClose} wide>
      <form onSubmit={save} className="space-y-5">
        <p className="text-sm text-text-muted">Compare with the <a className={link} href={`api/measurements/tests/${test.id}/file`}>PDF</a>. What you save here is what the coach uses.</p>
        {test.result?.uncertain.length > 0 && <Notice>To check: {test.result.uncertain.join(' ')}</Notice>}
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Name"><input className={inputStyle} value={r.title} required maxLength={120} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Date of the test"><input type="date" className={inputStyle} value={r.day ?? ''} required onChange={(e) => set({ day: e.target.value || null })} /></Field>
          {pick('sport', 'Sport', SPORTS.map((s) => [s, words(s)]))}{pick('kind', 'Kind', Object.entries(KINDS))}{pick('loadUnit', 'Load in', [['km/h', 'km/h'], ['W', 'Watt'], ['none', 'None']])}
          {single('maxHeartRate', 'Maximum heart rate (bpm)')}{single('vo2max', 'VO₂ max (ml/kg/min)')}{single('weightKg', 'Weight (kg)')}
        </div>
        {rows('thresholds', 'Thresholds', [['name', 'Threshold'], ['heartRate', 'Heart rate'], ['load', unit], ['lactate', 'Lactate']])}
        {rows('zones', 'Zones', [['name', 'Zone'], ['heartRateLow', 'From bpm'], ['heartRateHigh', 'To bpm'], ['loadLow', `From ${unit}`], ['loadHigh', `To ${unit}`]], { name: '', heartRateLow: null, heartRateHigh: null, loadLow: null, loadHigh: null })}
        {rows('steps', 'Steps of the test', [['load', unit], ['heartRate', 'Heart rate'], ['lactate', 'Lactate']], { load: null, heartRate: null, lactate: null })}
        <Field label="Conclusion"><textarea rows={3} className={inputStyle} value={r.summary} onChange={(e) => set({ summary: e.target.value })} /></Field>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Save</Button></div>
      </form>
    </Modal>
  );
}

// ── power meters ─────────────────────────────────────────────────────────
const maker = (text) => words((text ?? 'Unknown').replace(/^_4I+S$/, '4iiii').toLowerCase());
const meterName = (m) => m.name || maker(m.manufacturer);
const signed = (v) => `${v > 0 ? '+' : ''}${number(v, Number.isInteger(v) ? 0 : 1)}%`;
function Meters({ meters, reload }) {
  if (!meters.length) return null;
  return (
    <section className="space-y-4">
      <div><h2 className="text-xl font-bold">Power meters</h2><p className="text-sm text-text-muted max-w-prose">Is one of them off? Enter how much to add or take off. It then counts for every ride with that meter, here and for the coach. Nothing changes in Garmin, and Garmin's training load stays as it is.</p></div>
      <div className="grid lg:grid-cols-3 gap-4">{meters.map((m) => <Meter key={`${m.serial} ${m.percent} ${m.name}`} meter={m} reference={meters.find((x) => x.serial === m.compared?.with)} reload={reload} />)}</div>
    </section>
  );
}
function Meter({ meter: m, reference, reload }) {
  const [name, setName] = useState(m.name ?? ''), [percent, setPercent] = useState(String(m.percent)), [error, setError] = useState(null), c = m.compared;
  const save = async (value) => {
    setError(null);
    try { await api(`measurements/meters/${encodeURIComponent(m.serial)}`, { method: 'PUT', body: { name, percent: Number(value) } }); await reload(); } catch (e) { setError(e.message); }
  };
  return (
    <Section title={meterName(m)} hint={`${maker(m.manufacturer)} …${m.serial.slice(-4)} · ${m.rides} rides, ${day(m.firstDay)} – ${day(m.lastDay)}`}>
      <dl className="grid grid-cols-2 gap-y-1 text-sm mb-3 tabular-nums"><dt className="text-text-muted">Measured average</dt><dd>{number(m.watts)} W at {number(m.heartRate)} bpm</dd><dt className="text-text-muted">Correction</dt><dd>{m.percent ? `${signed(m.percent)}: ${number(m.watts * (1 + m.percent / 100))} W` : 'None'}</dd></dl>
      {c?.clear && <Notice className="mb-3"><p>At the same heart rate this meter gives {c.percent < m.percent ? 'more' : 'less'} power than {reference ? meterName(reference) : 'your other meter'}, in {c.rides} rides compared with rides close in time. If the other one is right, this one needs about <strong>{signed(c.percent)}</strong>. An estimate: heat, wind and position count as well.</p><Button className="mt-2" onClick={() => save(c.percent)}>Use {signed(c.percent)}</Button></Notice>}
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(percent); }}>
        <div className="grid grid-cols-2 gap-3"><Field label="Name"><input className={inputStyle} maxLength={60} value={name} placeholder="Which bike" onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Correction in %"><input type="number" step="0.5" min="-50" max="50" required className={inputStyle} value={percent} onChange={(e) => setPercent(e.target.value)} /></Field></div>
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" disabled={name === (m.name ?? '') && Number(percent) === m.percent}>Save</Button>
      </form>
    </Section>
  );
}

// ── sensors ──────────────────────────────────────────────────────────────
const SENSOR = { HEART_RATE: 'heart rate', STRIDE_SPEED_DISTANCE: 'stride', RUN: 'running form', BIKE_POWER: 'power', FITNESS_EQUIPMENT: 'trainer', SHIFTING: 'shifting', OTHER: 'other' };
const Sensors = ({ sensors }) => (
  <section className="space-y-4">
    <div><h2 className="text-xl font-bold">Sensors</h2><p className="text-sm text-text-muted">Everything that was connected during an activity, as far as the history is in.</p></div>
    <Table rows={sensors} rowKey={(s) => s.serial} empty="No sensors seen yet." columns={[
      { label: 'Sensor', render: (s) => <span><span className="font-medium">{s.name ?? maker(s.manufacturer)}</span> <span className="text-text-muted">{s.name ? `${maker(s.manufacturer)} ` : ''}…{s.serial.slice(-4)}</span></span> },
      { label: 'Measures', render: (s) => words(s.kinds.map((k) => SENSOR[k] ?? words(k).toLowerCase()).join(', ')) }, { label: 'Activities', right: true, render: (s) => number(s.activities) },
      { label: 'First', right: true, render: (s) => day(s.firstDay) }, { label: 'Last', right: true, render: (s) => day(s.lastDay) },
      { label: 'Battery', right: true, render: (s) => (s.battery ? <span className={s.battery === 'LOW' || s.battery === 'CRITICAL' ? 'text-danger font-medium' : ''}>{words(s.battery.toLowerCase())}</span> : '–') }]} />
  </section>
);
