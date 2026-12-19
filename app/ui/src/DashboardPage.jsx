import { useState } from 'react';
import { api, useApi } from './api.js';
import { ColumnChart, TrendChart } from './charts.jsx';
import { RecordsDialog } from './DataPages.jsx';
import { addDays, dayMonth, days, daysBetween, monday, monthName, period, shift, shortWeekday, weekNumber } from './dates.js';
import { duration, number, words } from './format.js';
import { CountsAs } from './CountsAs.jsx';
import { LoadAndRecovery } from './LoadAndRecovery.jsx';
import { Weight } from './Weight.jsx';
import { Section, Tile } from './tiles.jsx';
import { Button, Card, Notice } from './ui.jsx';

const PLANNED = { id: 'planned', label: 'Planned', color: 'var(--chart-neutral)' };
const DONE = { id: 'done', label: 'Done from plan', color: 'var(--chart-1)' };
const EXTRA = { id: 'extra', label: 'Extra training', color: 'var(--chart-3)' };
const MOVEMENT = { id: 'movement', label: 'Movement', color: 'var(--chart-2)' };
const STATUS = {
  done: ['✓', 'Done', 'text-success'], missed: ['✗', 'Not done', 'text-danger'], planned: ['○', 'Planned', 'text-text-muted'],
  extra: ['+', 'Extra training', 'text-success'], movement: ['•', 'Movement', 'text-text-muted'], unknown: ['?', 'Not synced yet', 'text-text-muted'],
  skipped: ['–', 'Skipped', 'text-text-muted'], other: ['◇', 'Not training', 'text-text-muted'],
};

const sum = (list, value) => list.reduce((n, x) => n + (value(x) ?? 0), 0);
const doneSeconds = (entry) => sum(entry.activities, (a) => a.seconds);
const within = (entries, from, to) => entries.filter((e) => e.day >= from && e.day <= to);
function totals(entries) {
  const of = (status) => entries.filter((e) => e.status === status);
  const plan = entries.filter((e) => !['extra', 'movement', 'skipped', 'other'].includes(e.status)), load = (list) => sum(list.flatMap((e) => e.activities), (a) => a.load);
  return {
    sessions: plan.length, completed: plan.filter((e) => e.status === 'done').length,
    missed: plan.filter((e) => e.status === 'missed').length, ahead: plan.filter((e) => e.status === 'planned').length,
    planned: sum(plan, (e) => e.plannedSeconds), done: sum(plan, doneSeconds),
    skipped: of('skipped').length, extras: of('extra').length, extra: sum(of('extra'), doneSeconds), load: load([...plan, ...of('extra')]),
    movements: of('movement').length, movement: sum(of('movement'), doneSeconds), movementLoad: load(of('movement')),
  };
}
const hours = (seconds) => seconds / 3600;

export default function DashboardPage() {
  const { data: trends, error } = useApi('data/trends', 60000);
  return (
    <div className="space-y-6">
      <LoadAndRecovery />
      <Planning />
      <Weight />
      {error && <Notice tone="danger">{error}</Notice>}
      {trends && <Trends {...trends} />}
    </div>
  );
}

// ── planned and done ─────────────────────────────────────────────────────
function Planning() {
  const now = new Date(), local = new Date(now - now.getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
  const [{ view, day }, setPeriod] = useState({ view: 'week', day: local });
  const [open, setOpen] = useState(null);
  const p = period(view, day);
  // The month view shows whole weeks.
  const from = view === 'month' ? monday(p.from) : p.from, to = view === 'month' ? addDays(monday(p.to), 6) : p.to;
  const { data, error, reload } = useApi(`data/planning?from=${from}&to=${to}`, 60000);
  const current = data?.from === from && data?.to === to;
  const entries = data ? within(data.entries, p.from, p.to) : [];
  const t = totals(entries), due = t.completed + t.missed;
  const go = (next) => setPeriod((old) => ({ ...old, ...next }));
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold mr-auto">{p.title}{p.subtitle && <span className="ml-3 text-sm font-normal text-text-muted">{p.subtitle}</span>}</h2>
        <div className="flex gap-1">
          <Button aria-label={`Previous ${view}`} onClick={() => go({ day: shift(view, day, -1) })}>‹</Button>
          <Button onClick={() => go({ day: local })}>Today</Button>
          <Button aria-label={`Next ${view}`} onClick={() => go({ day: shift(view, day, 1) })}>›</Button>
        </div>
        <div role="group" aria-label="Period" className="flex gap-1">
          {['week', 'month', 'year'].map((v) => <Button key={v} variant={v === view ? 'primary' : 'subtle'} aria-pressed={v === view} onClick={() => go({ view: v })}>{words(v)}</Button>)}
        </div>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {current && data.syncedFrom && p.from < data.syncedFrom && (
        <Notice>Activities are in from {dayMonth(data.syncedFrom)} {data.syncedFrom.slice(0, 4)}. Anything earlier is not complete while the sync works back.</Notice>
      )}
      {current && !data.syncedFrom && <Notice>No activities yet. They appear here once the Garmin sync has fetched them.</Notice>}
      {current && data.calendarFrom && p.from < data.calendarFrom && (
        <Notice>Garmin’s calendar goes back to {dayMonth(data.calendarFrom)} {data.calendarFrom.slice(0, 4)}. Before that, only workouts you did are known, not the ones you missed.</Notice>
      )}
      {data && (
        <div className={`space-y-4 ${current ? '' : 'opacity-50'}`}>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Tile label="Planned sessions done" value={t.sessions ? `${t.completed} of ${t.sessions}` : '–'}>
              {t.sessions ? [due > 0 && `${Math.round(100 * t.completed / due)}% of those due`, t.missed > 0 && `${t.missed} not done`, t.skipped > 0 && `${t.skipped} skipped`, t.ahead > 0 && `${t.ahead} to go`].filter(Boolean).join(' · ') : 'Nothing planned'}
            </Tile>
            <Tile label="Time from plan" value={duration(t.done)}>{t.sessions ? `of ${duration(t.planned)} planned` : 'Nothing planned'}</Tile>
            <Tile label="Extra training" value={duration(t.extra)}>{t.extras} {t.extras === 1 ? 'session' : 'sessions'} without a plan</Tile>
            <Tile label="All training" value={duration(t.done + t.extra)}>Load {number(t.load)}</Tile>
            <Tile label="Movement" value={duration(t.movement)}>{t.movements} recorded, load {number(t.movementLoad)}</Tile>
          </div>
          {view === 'week' && <Week from={p.from} entries={entries} today={data.today} onOpen={setOpen} onChanged={reload} />}
          {view === 'month' && <Month {...{ from, to }} month={p.from.slice(0, 7)} entries={data.entries} today={data.today} onOpen={(d) => go({ view: 'week', day: d })} />}
          <div className="grid lg:grid-cols-2 gap-4">
            <Section title={`Hours per ${{ week: 'day', month: 'week', year: 'month' }[view]}`} hint={view === 'week' ? 'On the day you did it.' : `Select a ${view === 'year' ? 'month' : 'week'} to open it.`}>
              <ColumnChart label="Planned and done hours" unit=" h" groups={[[PLANNED], [DONE, EXTRA, MOVEMENT]]}
                onOpen={view === 'week' ? undefined : (d) => go({ view: d.view, day: d.key })}
                data={p.buckets.map((b) => {
                  const s = totals(within(entries, b.from, b.to));
                  return { key: b.from, label: b.label, title: b.title, view: b.view, sessions: s,
                    values: { planned: hours(s.planned), done: hours(s.done), extra: hours(s.extra), movement: hours(s.movement) } };
                })}
                details={(d) => (d.sessions.sessions ? [{ label: 'planned sessions done', value: `${d.sessions.completed} of ${d.sessions.sessions}` }] : [])} />
            </Section>
            <TimePerType entries={entries} buckets={p.buckets} />
          </div>
          <Sports entries={entries} />
        </div>
      )}
      {open && <RecordsDialog title={open.name ?? 'Activity'} source={open.source} id={open.id} onClose={() => setOpen(null)} />}
    </section>
  );
}

const Mark = ({ status }) => {
  const [icon, label, tone] = STATUS[status];
  return <span className={`font-medium ${tone}`}><span aria-hidden="true">{icon}</span> {label}</span>;
};

function Week({ from, entries, today, onOpen, onChanged }) {
  return (
    <div className="grid sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
      {days(from, addDays(from, 6)).map((d) => {
        const list = within(entries, d, d);
        return (
          <Card key={d} className={`p-3 min-w-0 ${d === today ? 'ring-2 ring-primary' : ''}`}>
            <div className="flex justify-between text-sm mb-2"><strong>{shortWeekday(d)}</strong><span className="text-text-muted">{dayMonth(d)}</span></div>
            <div className="space-y-2 text-xs">{list.map((e, i) => <Entry key={i} entry={e} onOpen={onOpen} onChanged={onChanged} />)}</div>
            {list.length === 0 && <p className="text-xs text-text-muted">{d < today ? 'Nothing recorded' : 'Nothing planned'}</p>}
          </Card>
        );
      })}
    </div>
  );
}

function Entry({ entry: e, onOpen, onChanged }) {
  return (
    <div className="rounded border border-border overflow-hidden">
      {e.status !== 'extra' && e.status !== 'movement' && (
        <div className="bg-surface-raised p-2">
          <div className="text-text-muted">Plan · {words(e.sport)}</div>
          <div className="font-medium break-words">{e.name}</div>
          <div className="tabular-nums">{duration(e.plannedSeconds)}{e.plannedDay && e.plannedDay !== e.day && ` · planned for ${shortWeekday(e.plannedDay)} ${dayMonth(e.plannedDay)}`}</div>
        </div>
      )}
      {e.activities.map((a) => (
        <div key={a.id}>
        <button type="button" onClick={() => onOpen(a)} className="block w-full text-left p-2 hover:bg-surface-raised">
          <Mark status={e.status} /><span className="text-text-muted"> · {words(a.type)}</span>
          <span className="block break-words">{a.name}</span>
          <span className="block tabular-nums">{[a.km > 0 && `${number(a.km, 1)} km`, duration(a.seconds), a.heartRate && `${number(a.heartRate)} bpm`].filter(Boolean).join(' · ')}</span>
        </button>
        <div className="px-2 pb-2"><CountsAs activity={a} onChanged={onChanged} /></div>
        </div>
      ))}
      {e.activities.length === 0 && <div className="p-2"><Mark status={e.status} />{e.status === 'done' && <span className="text-text-muted"> · not recorded</span>}</div>}
      {(e.changed || e.own || e.note) && <Changed entry={e} onChanged={onChanged} />}
    </div>
  );
}

// The athlete's own change to the plan. It is made through an assistant and can be undone here.
function Changed({ entry: e, onChanged }) {
  const [error, setError] = useState(null);
  const action = e.changed ? 'undo' : 'remove';
  const act = async () => {
    try { await api(`data/plan/${encodeURIComponent(e.plannedId)}/${action}`, { method: 'POST' }); await onChanged(); } catch (err) { setError(err.message); }
  };
  return (
    <div className="px-2 pb-2 text-text-muted">
      {e.note && <p className="italic break-words">{e.note}</p>}
      {e.own ? 'Added by you' : 'Changed by you'} · <button type="button" onClick={act} className="text-primary dark:text-info hover:underline">{words(action)}</button>
      {error && <p className="text-danger">{error}</p>}
    </div>
  );
}

function Month({ from, to, month, entries, today, onOpen }) {
  const weeks = days(from, to).filter((_, i) => i % 7 === 0);
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[56rem] table-fixed text-xs">
        <thead className="bg-surface-raised"><tr>{days(from, addDays(from, 6)).map((d) => <th key={d} className="p-2 text-left font-medium">{shortWeekday(d)}</th>)}<th className="p-2 text-left font-medium">Whole week</th></tr></thead>
        <tbody className="divide-y divide-border">
          {weeks.map((w) => {
            const t = totals(within(entries, w, addDays(w, 6)));
            return (
              <tr key={w} className="align-top">
                {days(w, addDays(w, 6)).map((d) => (
                  <td key={d} className={`p-2 ${d.startsWith(month) ? '' : 'opacity-50'}`}>
                    <div className={d === today ? 'font-bold' : 'text-text-muted'}>{Number(d.slice(8))}{d === today && ' · today'}</div>
                    {within(entries, d, d).map((e, i) => {
                      const [icon, label, tone] = STATUS[e.status];
                      return (
                        <div key={i} title={`${label}: ${e.name}`} className="flex gap-1 mt-1">
                          <span className={`font-bold ${tone}`} role="img" aria-label={label}>{icon}</span>
                          <span className="min-w-0"><span className="block truncate">{e.status === 'extra' || e.status === 'movement' ? words(e.sport) : e.name}</span>
                            <span className="text-text-muted tabular-nums">{duration(e.activities.length ? doneSeconds(e) : e.plannedSeconds)}</span></span>
                        </div>
                      );
                    })}
                  </td>
                ))}
                <td className="p-2 bg-surface-raised tabular-nums">
                  <button type="button" className="text-primary dark:text-info hover:underline font-medium" onClick={() => onOpen(w)}>Week {weekNumber(w)}</button>
                  <div>{t.completed} of {t.sessions} planned</div>
                  <div>{duration(t.done)} / {duration(t.planned)}</div>
                  <div className="text-text-muted">+ {duration(t.extra)} extra</div>
                  <div className="text-text-muted">• {duration(t.movement)} movement</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="p-2 text-xs text-text-muted flex flex-wrap gap-x-4">{Object.values(STATUS).map(([icon, label]) => <span key={label}>{icon} {label}</span>)}</p>
    </Card>
  );
}

// Kinds of training. What is not listed is "Other".
const TYPES = [
  { id: 'cycling', label: 'Cycling', color: 'var(--chart-1)', sports: ['cycling'] },
  { id: 'running', label: 'Running', color: 'var(--chart-2)', sports: ['running'] },
  { id: 'core', label: 'Core and yoga', color: 'var(--chart-3)', sports: ['yoga', 'pilates', 'strength', 'mobility', 'stretching', 'barre', 'indoor_cardio'] },
  { id: 'other', label: 'Other', color: 'var(--chart-neutral)' },
];
const typeOf = (sport) => (TYPES.find((t) => t.sports?.includes(sport)) ?? TYPES.at(-1)).id;

function TimePerType({ entries, buckets }) {
  const perType = (list) => {
    const activities = list.filter((e) => e.status !== 'movement').flatMap((e) => e.activities);
    return Object.fromEntries(TYPES.map((t) => [t.id, sum(activities.filter((a) => typeOf(a.sport) === t.id), (a) => a.seconds)]));
  };
  const all = perType(entries), total = sum(Object.values(all), (v) => v);
  return (
    <Section title="Training time per type" hint={total ? TYPES.filter((t) => all[t.id]).map((t) => `${t.label} ${duration(all[t.id])} (${Math.round(100 * all[t.id] / total)}%)`).join(' · ') : 'No training in this period. Movement is not counted here.'}>
      <ColumnChart label="Training hours per type" unit=" h" groups={[TYPES]}
        data={buckets.map((b) => {
          const list = within(entries, b.from, b.to);
          return { key: b.from, label: b.label, title: b.title, movement: totals(list).movement, values: Object.fromEntries(Object.entries(perType(list)).map(([k, v]) => [k, hours(v)])) };
        })}
        details={(d) => (d.movement ? [{ label: 'movement, not in the chart', value: duration(d.movement) }] : [])} />
    </Section>
  );
}

function Sports({ entries: all }) {
  const entries = all.filter((e) => e.status !== 'other' && e.status !== 'skipped');
  const sports = [...new Set(entries.map((e) => e.sport))].map((sport) => ({ sport, ...totals(entries.filter((e) => e.sport === sport)) }))
    .sort((a, b) => b.done + b.extra + b.movement - a.done - a.extra - a.movement);
  return (
    <Section title="By sport">
      <div className="overflow-x-auto"><table className="w-full text-sm mt-2 tabular-nums">
        <thead className="text-text-muted"><tr>{['Sport', 'Sessions', 'Planned', 'Done', 'Extra', 'Movement'].map((h, i) => <th key={h} className={`py-1.5 pl-2 font-medium ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{sports.map((s) => (
          <tr key={s.sport}><td className="py-1.5 pl-2">{words(s.sport)}</td><td className="text-right">{s.sessions ? `${s.completed} of ${s.sessions}` : '–'}</td>
            <td className="text-right">{s.planned ? duration(s.planned) : '–'}</td><td className="text-right">{s.done ? duration(s.done) : '–'}</td><td className="text-right">{s.extra ? duration(s.extra) : '–'}</td><td className="text-right">{s.movement ? duration(s.movement) : '–'}</td></tr>
        ))}</tbody>
      </table></div>
      {sports.length === 0 && <p className="text-sm text-text-muted mt-2">Nothing planned or done.</p>}
    </Section>
  );
}

// ── running and recovery ─────────────────────────────────────────────────
const mean = (list) => (list.length ? sum(list, (v) => v) / list.length : null);
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? null;

function Trends({ runs, restingHeartRate, decoupling, today, syncedFrom }) {
  const since = addDays(today, -365), thisWeek = monday(today);
  const weeks = Array.from({ length: 16 }, (_, i) => addDays(thisWeek, 7 * (i - 15))).map((w) => {
    const list = runs.filter((r) => r.day >= w && r.day <= addDays(w, 6));
    return { key: w, label: dayMonth(w), title: `Week of ${dayMonth(w)}`, values: { km: sum(list, (r) => r.km), longest: Math.max(0, ...list.map((r) => r.km)) } };
  });
  const easy = runs.filter((r) => r.easy);
  const points = (list, key, title = (r) => `${dayMonth(r.day)} · ${r.name}`) => list.filter((r) => r[key] != null).map((r) => ({ x: daysBetween(since, r.day) / 365, value: r[key], title: title(r) }));
  const months = days(since, today).filter((d) => d.endsWith('-01') && Number(d.slice(5, 7)) % 2 === 0).map((d) => ({ x: daysBetween(since, d) / 365, label: monthName(d, 'short') }));
  const last = (key) => mean(easy.map((r) => r[key]).filter((v) => v != null).slice(-5));
  const earlier = median(easy.filter((r) => r.day < addDays(today, -60)).map((r) => r.efficiency).filter((v) => v != null));
  const efficiency = last('efficiency'), change = earlier && efficiency && 100 * (efficiency / earlier - 1);
  const longest = runs.filter((r) => r.day >= addDays(today, -30)).reduce((best, r) => (r.km > (best?.km ?? 0) ? r : best), null);
  const resting = mean(restingHeartRate.filter((r) => r.day > addDays(today, -7)).map((r) => r.value));
  const usual = mean(restingHeartRate.filter((r) => r.day <= addDays(today, -7) && r.day > addDays(today, -67)).map((r) => r.value));
  const signed = (v, digits) => `${v > 0 ? '+' : ''}${number(v, digits)}`;
  const chart = (title, hint, key, props) => {
    const data = points(easy, key);
    return <Section title={title} hint={hint}>{data.length > 1 ? <TrendChart points={data} months={months} label={title} {...props} /> : <p className="text-sm text-text-muted">Not enough easy runs yet.</p>}</Section>;
  };
  return (
    <section className="space-y-4">
      <div><h2 className="text-xl font-bold">Running and recovery</h2>
        <p className="text-sm text-text-muted">The last 12 months. A run counts as easy when at least 75% of it is below heart rate zone 3.
          {syncedFrom > since && ` Activities are in from ${dayMonth(syncedFrom)} ${syncedFrom.slice(0, 4)}; older ones are still being fetched.`}</p></div>
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <Tile label="Running this week" value={`${number(weeks.at(-1).values.km, 1)} km`}>{number(mean(weeks.slice(-5, -1).map((w) => w.values.km)), 1)} km on average in the 4 weeks before</Tile>
        <Tile label="Longest run" value={longest ? `${number(longest.km, 1)} km` : '–'}>{longest ? `${dayMonth(longest.day)}, last 30 days` : 'No runs in the last 30 days'}</Tile>
        <Tile label="Efficiency" value={number(efficiency, 2)}>{change == null ? 'Last 5 easy runs' : `Last 5 easy runs, ${signed(change, 1)}% against over 2 months ago`}</Tile>
        <Tile label="Cadence" value={efficiency ? `${number(last('cadence'))} spm` : '–'}>Last 5 easy runs</Tile>
        <Tile label="Decoupling" value={decoupling ? `${signed(decoupling.value, 1)}%` : '–'}>{decoupling ? `${dayMonth(decoupling.day)}, ${number(decoupling.km, 1)} km. Under 5% is good` : 'Needs a steady, easy run of 45 minutes'}</Tile>
        <Tile label="Resting heart rate" value={resting ? `${number(resting)} bpm` : '–'}>{usual ? `Last 7 days. ${number(usual)} in the 60 days before` : 'Last 7 days'}</Tile>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Section title="Distance per week" hint="Kilometres per week and your longest run, last 16 weeks.">
          <ColumnChart data={weeks} groups={[[{ id: 'km', label: 'Distance', color: 'var(--chart-1)' }]]} dot={{ id: 'longest', label: 'Longest run', color: 'var(--chart-2)' }} unit=" km" label="Running distance per week" />
        </Section>
        {chart('Aerobic efficiency', 'Metres per heartbeat on easy runs, corrected for hills where Garmin does so. Higher is fitter.', 'efficiency', { color: 'var(--chart-1)', digits: 2 })}
        {chart('Cadence', 'Steps per minute on easy runs.', 'cadence', { color: 'var(--chart-3)' })}
        {chart('Ground contact time', 'Milliseconds per step on easy runs. Shorter is usually more economical.', 'groundContact', { color: 'var(--chart-1)', unit: ' ms' })}
        <Section title="Resting heart rate" hint="Beats per minute per day, with the average of 7 days.">
          {restingHeartRate.length > 1 ? <TrendChart points={points(restingHeartRate, 'value', (r) => dayMonth(r.day))} months={months} window={7} color="var(--chart-2)" unit=" bpm" label="Resting heart rate" lineLabel="Average of 7 days" pointLabel="Day" />
            : <p className="text-sm text-text-muted">No measurements yet.</p>}
        </Section>
      </div>
    </section>
  );
}
