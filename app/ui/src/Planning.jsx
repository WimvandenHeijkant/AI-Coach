import { useState } from 'react';
import { api, useApi } from './api.js';
import { ColumnChart } from './charts.jsx';
import { openActivity } from './DataPages.jsx';
import { addDays, dayMonth, days, monday, period, shift, shortWeekday, weekNumber } from './dates.js';
import { duration, number, words } from './format.js';
import { CountsAs } from './CountsAs.jsx';
import { localToday } from './period.js';
import { Section, Tile } from './tiles.jsx';
import { Button, Card, Notice } from './ui.jsx';
import { DoneMark, shareText, workText } from './visuals.jsx';

const PLANNED = { id: 'planned', label: 'Planned', color: 'var(--chart-neutral)' };
const DONE = { id: 'done', label: 'Done from plan', color: 'var(--chart-1)' };
const EXTRA = { id: 'extra', label: 'Extra training', color: 'var(--chart-3)' };
const MOVEMENT = { id: 'movement', label: 'Movement', color: 'var(--chart-2)' };
export const STATUS = {
  done: ['✓', 'Done', 'text-success'], missed: ['✗', 'Not done', 'text-danger'], planned: ['○', 'Planned', 'text-text-muted'],
  extra: ['+', 'Extra training', 'text-success'], movement: ['•', 'Movement', 'text-text-muted'], unknown: ['?', 'Not synced yet', 'text-text-muted'],
  skipped: ['–', 'Skipped', 'text-text-muted'], other: ['◇', 'Not training', 'text-text-muted'],
};

// Made by an assistant for the Garmin calendar: on its way, or there already.
export const byCoach = (e) => Boolean(e.coachWorkout || e.name?.startsWith('AI Coach: '));
const statusOf = (e) => (e.replacedBy && e.status === 'skipped' ? ['⇄', 'Replaced', 'text-text-muted'] : STATUS[e.status]);

// The mark of one entry: what became of it, and for a done session how much of it.
export function PlanMark({ entry: e, className = '' }) {
  const [icon, label, tone] = statusOf(e), text = `${label}${e.share ? `, ${shareText(e.share)}` : ''}`;
  return <span role="img" aria-label={text} title={`${text}: ${e.name}`} className={`font-bold ${tone} ${className}`}>{e.share ? <DoneMark share={e.share} /> : icon}</span>;
}
export const PlanLegend = ({ statuses, shares }) => (
  <p className="mt-3 text-xs text-text-muted flex flex-wrap gap-x-4 gap-y-1">
    {shares && [[0.5, 'Partly done'], [1, 'Done'], [1.2, 'More than planned']].map(([share, label]) => <span key={label}><DoneMark share={share} /> {label}</span>)}
    {statuses.map((s) => <span key={s}><span className={`font-bold ${STATUS[s][2]}`}>{STATUS[s][0]}</span> {STATUS[s][1]}{s === 'done' && shares ? ', no planned time' : ''}</span>)}
  </p>
);
// The statuses for a legend: a tick only where a done session has no planned time.
export const legendOf = (entries, order) => ({ shares: entries.some((e) => e.share), statuses: order.filter((s) => entries.some((e) => e.status === s && !e.share)) });

const sum = (list, value) => list.reduce((n, x) => n + (value(x) ?? 0), 0);
const doneSeconds = (entry) => sum(entry.activities, (a) => a.seconds);
export const within = (entries, from, to) => entries.filter((e) => e.day >= from && e.day <= to);
export function totals(entries) {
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

// This week and the three before, the latest first: a mark per session on its day, and how much of the plan was done.
const SHOWN = ['done', 'missed', 'planned', 'extra', 'skipped', 'unknown'];
function PlanWeeks({ today, onOpen }) {
  const first = addDays(monday(today), -21), last = addDays(first, 27);
  const { data, error } = useApi(`data/planning?from=${first}&to=${last}`, 60000);
  const entries = (data?.entries ?? []).filter((e) => SHOWN.includes(e.status)), all = totals(entries), due = all.completed + all.missed;
  const note = [due > 0 && 'planned sessions done', all.extras > 0 && `${all.extras} extra`, all.ahead > 0 && `${all.ahead} to go`];
  return (
    <Card className="p-4 min-h-72">
      <h3 className="font-semibold">Last 4 weeks</h3>
      {error && <Notice tone="danger" className="mt-2">{error}</Notice>}
      {data && <>
        <p className="mb-2 mt-1"><span className="text-2xl font-semibold">{due ? `${all.completed} of ${due}` : 'No plan'}</span> <span className="text-sm text-text-muted ml-1">{note.filter(Boolean).join(' · ')}</span></p>
        <table className="w-full text-sm tabular-nums">
          <thead className="text-xs text-text-muted"><tr>
            <th className="text-left font-medium py-1">Week of</th>
            {days(first, addDays(first, 6)).map((d) => <th key={d} className="font-medium sm:w-[6%]"><span className="sm:hidden">{shortWeekday(d).slice(0, 1)}</span><span className="hidden sm:inline">{shortWeekday(d)}</span></th>)}
            <th className="text-right font-medium">Sessions</th>
            <th className="hidden md:table-cell text-left font-medium pl-6 w-1/4">Time from plan</th>
            <th className="hidden md:table-cell text-right font-medium">Extra</th>
          </tr></thead>
          <tbody className="divide-y divide-border">
            {[21, 14, 7, 0].map((n) => addDays(first, n)).map((week) => {
              const list = within(entries, week, addDays(week, 6)), t = totals(list);
              return (
                <tr key={week} className="cursor-pointer hover:bg-surface-raised" onClick={() => onOpen(week)}>
                  <td className="py-2.5 whitespace-nowrap"><button type="button" className="text-primary dark:text-info hover:underline">{dayMonth(week)}</button></td>
                  {days(week, addDays(week, 6)).map((d) => (
                    <td key={d} className={`text-center ${d === today ? 'bg-primary/10 rounded' : ''}`}>
                      {within(list, d, d).map((e, i) => {
                        return <PlanMark key={i} entry={e} />;
                      })}
                    </td>
                  ))}
                  <td className="text-right whitespace-nowrap">{t.sessions ? `${t.completed} of ${t.sessions}` : '–'}</td>
                  <td className="hidden md:table-cell pl-6">
                    {t.planned > 0 ? <>
                      <span>{duration(t.done)} <span className="text-text-muted">of {duration(t.planned)}</span></span>
                      <span aria-hidden="true" className="block h-1.5 mt-1 rounded-full bg-border overflow-hidden"><span className="block h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.min(100, 100 * t.done / t.planned)}%` }} /></span>
                    </> : '–'}
                  </td>
                  <td className="hidden md:table-cell text-right whitespace-nowrap">{t.extra ? duration(t.extra) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <PlanLegend {...legendOf(entries, SHOWN)} />
      </>}
    </Card>
  );
}

// ── planned and done ─────────────────────────────────────────────────────
// start: the day whose week opens first.
export function Planning({ start }) {
  const local = localToday();
  const [{ view, day }, setPeriod] = useState({ view: 'week', day: start ?? local });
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
      <PlanWeeks today={local} onOpen={(week) => { go({ view: 'week', day: week }); document.getElementById('plan-period').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }} />
      <div id="plan-period" className="flex flex-wrap items-center gap-3">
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
          {view === 'week' && <Week from={p.from} entries={entries} peaks={data.onlyInTrainingPeaks ?? []} today={data.today} onOpen={openActivity} onChanged={reload} />}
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
    </section>
  );
}

const Mark = ({ entry }) => {
  const [icon, label, tone] = statusOf(entry);
  return <span className={`font-medium ${tone}`}><span aria-hidden="true">{icon}</span> {label}</span>;
};

function Week({ from, entries, peaks, today, onOpen, onChanged }) {
  return (
    <div className="grid sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
      {days(from, addDays(from, 6)).map((d) => {
        const list = within(entries, d, d);
        return (
          <Card key={d} className={`p-3 min-w-0 ${d === today ? 'ring-2 ring-primary' : ''}`}>
            <div className="flex justify-between text-sm mb-2"><strong>{shortWeekday(d)}</strong><span className="text-text-muted">{dayMonth(d)}</span></div>
            <div className="space-y-2 text-xs">{list.map((e, i) => <Entry key={i} entry={e} onOpen={onOpen} onChanged={onChanged} />)}</div>
            {peaks.filter((t) => t.day === d).map((t) => <OnlyInTrainingPeaks key={t.uid} event={t} />)}
            {list.length === 0 && !peaks.some((t) => t.day === d) && <p className="text-xs text-text-muted">{d < today ? 'Nothing recorded' : 'Nothing planned'}</p>}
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
          {e.coachWorkout && e.coachWorkout !== 'scheduled' && <div className={e.coachWorkout === 'failed' ? 'text-danger' : 'text-text-muted'}>{e.coachWorkout === 'failed' ? 'Not in Garmin' : 'On its way to Garmin'}</div>}
          <div className="tabular-nums">{duration(e.plannedSeconds)}{e.plannedDay && e.plannedDay !== e.day && ` · planned for ${shortWeekday(e.plannedDay)} ${dayMonth(e.plannedDay)}`}</div>
          {e.trainingPeaks && <Described tp={e.trainingPeaks} />}
        </div>
      )}
      {e.activities.map((a) => (
        <div key={a.id}>
        <button type="button" onClick={() => onOpen(a)} className="block w-full text-left p-2 hover:bg-surface-raised">
          <PlanMark entry={e} /><span className="text-text-muted"> {e.share ? `${number(e.share * 100)}%` : STATUS[e.status][1]} · {words(a.type)}</span>
          <span className="block break-words">{a.name}</span>
          {e.work?.planned > 0 && <span className="block">{workText(e.work)}</span>}
          <span className="block tabular-nums">{[a.km > 0 && `${number(a.km, 1)} km`, duration(a.seconds), a.heartRate && `${number(a.heartRate)} bpm`].filter(Boolean).join(' · ')}</span>
        </button>
        <div className="px-2 pb-2"><CountsAs activity={a} onChanged={onChanged} /></div>
        </div>
      ))}
      {e.activities.length === 0 && <div className="p-2"><Mark entry={e} />{e.status === 'done' && <span className="text-text-muted"> · not recorded</span>}</div>}
      {(e.changed || e.own || e.note || byCoach(e) || e.garminMove) && <Changed entry={e} onChanged={onChanged} />}
    </div>
  );
}

// What TrainingPeaks says about a workout: its description, and the comments of coach and athlete.
function Described({ tp }) {
  const [open, setOpen] = useState(false);
  const said = (label, list) => list?.map((c, i) => <p key={`${label}${i}`} className="whitespace-pre-line break-words mt-1"><span className="font-medium">{label}{c.day ? `, ${shortDay(c.day)}` : ''}:</span> {c.text}</p>);
  if (!tp.description && !tp.coachComments?.length && !tp.athleteComments?.length) return null;
  return (
    <div className="mt-1 text-text-muted">
      <button type="button" onClick={() => setOpen(!open)} className="text-primary dark:text-info hover:underline">{open ? 'Hide' : 'From TrainingPeaks'}</button>
      {open && <>
        {tp.description && <p className="whitespace-pre-line break-words mt-1">{tp.description}</p>}
        {said('Coach', tp.coachComments)}{said('You', tp.athleteComments)}
      </>}
    </div>
  );
}
const shortDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// In TrainingPeaks, not in Garmin's calendar: shown, but not counted as done or missed.
function OnlyInTrainingPeaks({ event: t }) {
  return (
    <div className="mt-2 rounded border border-dashed border-border p-2 text-xs">
      <div className="text-text-muted">TrainingPeaks only{t.sport ? ` · ${words(t.sport)}` : ''}</div>
      <div className="font-medium break-words">{t.title ?? 'Untitled'}</div>
      <Described tp={t} />
    </div>
  );
}

// The athlete's own change to the plan. It is made through an assistant and can be undone here.
function Changed({ entry: e, onChanged }) {
  const [error, setError] = useState(null);
  const m = e.garminMove, today = localToday();
  // Moved in Garmin from here: going back is another move in Garmin, not only here.
  const action = m && m.status !== 'failed' ? (m.status === 'moved' && m.fromDay >= today ? 'move-back' : null) : e.changed ? 'undo' : 'remove';
  const who = m ? { moved: `Moved in Garmin from ${shortWeekday(m.fromDay)} ${dayMonth(m.fromDay)}; TrainingPeaks keeps the old day`, failed: `Not moved in Garmin${m.problem ? `: ${m.problem}` : ''}` }[m.status] ?? 'Being moved in Garmin'
    : byCoach(e) ? 'Made by AI Coach, in Garmin' : e.replacedBy ? 'Replaced in AI Coach; still in Garmin' : e.own ? 'Added by you' : 'Changed by you';
  const act = async () => {
    try { await api(`data/plan/${encodeURIComponent(e.plannedId)}/${action}`, { method: 'POST' }); await onChanged(); } catch (err) { setError(err.message); }
  };
  return (
    <div className="px-2 pb-2 text-text-muted">
      {e.note && <p className="italic break-words">{e.note}</p>}
      <span className={m?.status === 'failed' ? 'text-danger' : ''}>{who}</span>{action && <> · <button type="button" onClick={act} className="text-primary dark:text-info hover:underline">{action === 'move-back' ? 'Move back in Garmin' : words(action)}</button></>}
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
                      return (
                        <div key={i} className="flex gap-1 mt-1">
                          <PlanMark entry={e} />
                          <span className="min-w-0"><span className="block truncate">{e.status === 'extra' || e.status === 'movement' ? words(e.sport) : e.name}</span>
                            <span className="text-text-muted tabular-nums">{duration(e.activities.length ? doneSeconds(e) : e.plannedSeconds)}{e.share ? ` · ${number(e.share * 100)}%` : ''}</span></span>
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
      <div className="px-2 pb-2"><PlanLegend {...legendOf(entries, Object.keys(STATUS))} /></div>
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
