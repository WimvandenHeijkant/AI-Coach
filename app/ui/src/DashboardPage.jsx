// The main page: what matters at a glance. Every card opens a page with the details.
import { useEffect } from 'react';
import { useApi } from './api.js';
import { addDays, dayMonth, days, monday, shortWeekday } from './dates.js';
import { duration, number, words } from './format.js';
import { BalanceChart, Hrv, HrvChart, Load, RestingHeartRate, Sleep } from './LoadAndRecovery.jsx';
import { average, localToday } from './period.js';
import { Planning, STATUS, totals, within } from './Planning.jsx';
import { Running } from './Running.jsx';
import { Card, Notice } from './ui.jsx';
import { Weight } from './Weight.jsx';

const DETAILS = {
  load: ['Training load', Load], hrv: ['HRV', Hrv], plan: ['Planned and done', Planning], sleep: ['Sleep', Sleep],
  heart: ['Resting heart rate', RestingHeartRate], running: ['Running', Running], weight: ['Weight', Weight],
};
const to = (...path) => `#${['dashboard', ...path].join('/')}`;

export default function DashboardPage({ path: [topic, day] }) {
  return DETAILS[topic] ? <Detail key={`${topic}/${day}`} topic={topic} day={/^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) ? day : undefined} /> : <Overview />;
}

function Detail({ topic, day }) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const Topic = DETAILS[topic][1];
  return (
    <div className="space-y-6">
      <nav aria-label="Details" className="flex gap-1 overflow-x-auto text-sm">
        <a href={to()} className="px-3 py-1.5 whitespace-nowrap font-medium text-primary dark:text-info hover:underline">‹ Overview</a>
        {Object.entries(DETAILS).map(([id, [name]]) => (
          <a key={id} href={to(id)} aria-current={id === topic ? 'page' : undefined}
            className={`px-3 py-1.5 rounded-full whitespace-nowrap ${id === topic ? 'bg-surface-raised border border-border font-medium' : 'border border-transparent text-text-muted hover:text-text'}`}>{name}</a>
        ))}
      </nav>
      <Topic start={day} />
    </div>
  );
}

// ── overview ─────────────────────────────────────────────────────────────
function Overview() {
  const today = localToday(), from = addDays(today, -27), query = `from=${from}&to=${today}`;
  const load = useApi(`data/load?${query}`, 60000), recovery = useApi(`data/recovery?${query}`, 60000);
  const runs = useApi(`data/trends?${query}`, 60000), weight = useApi('data/weight', 60000);
  const now = load.data?.balance.at(-1), nights = recovery.data?.nights ?? [];
  const hrv = nights.findLast((n) => n.hrv != null), verdict = nights.findLast((n) => n.hrvStatus);
  const error = load.error ?? recovery.error ?? runs.error ?? weight.error;
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Dashboard</h1>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid lg:grid-cols-2 gap-4">
        <Focus topic="load" title="7-day load against long-term load" value={now && number(now.acute)}
          note={now && [`long-term ${number(now.chronic)}`, words(now.loadStatus).toLowerCase(), on(now.day, today)]}>
          {load.data && <BalanceChart from={from} to={today} balance={load.data.balance} table={false} />}
        </Focus>
        <Focus topic="hrv" title="Heart rate variability" value={hrv && `${number(hrv.hrv)} ms`}
          note={hrv && [hrv.day === today ? 'last night' : `night to ${dayMonth(hrv.day)}`, verdict && words(verdict.hrvStatus).toLowerCase()]}>
          {recovery.data && <HrvChart from={from} to={today} nights={nights} table={false} />}
        </Focus>
      </div>
      <PlanWeeks today={today} />
      <Glances {...{ today, now, nights, runs: runs.data?.runs, weighIns: weight.data?.weighIns }} />
    </div>
  );
}
const on = (day, today) => day !== today && `on ${dayMonth(day)}`;

// The whole card opens the details; the title is the link for keyboards and screen readers.
const opens = (href) => ({ onClick: (e) => { if (!e.target.closest('a')) window.location.hash = href; } });

function Focus({ topic, title, value, note, children }) {
  return (
    <div className="cursor-pointer min-w-0 group" {...opens(to(topic))}>
      <Card className="p-4 h-full min-h-80 group-hover:border-primary">
        <Title href={to(topic)}>{title}</Title>
        <p className="mb-3 mt-1 min-h-8"><span className="text-2xl font-semibold">{value}</span> <span className="text-sm text-text-muted ml-1">{note?.filter(Boolean).join(' · ')}</span></p>
        {children}
      </Card>
    </div>
  );
}
const Title = ({ href, children }) => (
  <h2 className="font-semibold flex justify-between gap-2"><a href={href} className="hover:underline">{children}</a><span aria-hidden="true" className="text-text-muted">›</span></h2>
);

// This week and the three before: a mark per session on its day, and how much of the plan was done.
const SHOWN = ['done', 'missed', 'planned', 'extra', 'skipped', 'unknown'];
function PlanWeeks({ today }) {
  const first = addDays(monday(today), -21), last = addDays(first, 27);
  const { data, error } = useApi(`data/planning?from=${first}&to=${last}`, 60000);
  const entries = (data?.entries ?? []).filter((e) => SHOWN.includes(e.status)), all = totals(entries), due = all.completed + all.missed;
  const note = [due > 0 && 'planned sessions done', all.extras > 0 && `${all.extras} extra`, all.ahead > 0 && `${all.ahead} to go`];
  return (
    <Card className="p-4 min-h-72">
      <Title href={to('plan')}>Planned and done, last 4 weeks</Title>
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
            {[0, 7, 14, 21].map((n) => addDays(first, n)).map((week) => {
              const list = within(entries, week, addDays(week, 6)), t = totals(list);
              return (
                <tr key={week} className="cursor-pointer hover:bg-surface-raised" {...opens(to('plan', week))}>
                  <td className="py-2.5 whitespace-nowrap"><a href={to('plan', week)} className="text-primary dark:text-info hover:underline">{dayMonth(week)}</a></td>
                  {days(week, addDays(week, 6)).map((d) => (
                    <td key={d} className={`text-center ${d === today ? 'bg-primary/10 rounded' : ''}`}>
                      {within(list, d, d).map((e, i) => {
                        const [icon, label, tone] = STATUS[e.status];
                        return <span key={i} role="img" aria-label={`${label}: ${e.name}`} title={`${label}: ${e.name}`} className={`font-bold ${tone}`}>{icon}</span>;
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
        <p className="mt-2 text-xs text-text-muted flex flex-wrap gap-x-4">{SHOWN.filter((s) => s !== 'unknown' && s !== 'skipped' || entries.some((e) => e.status === s)).map((s) => <span key={s}><span className={`font-bold ${STATUS[s][2]}`}>{STATUS[s][0]}</span> {STATUS[s][1]}</span>)}</p>
      </>}
    </Card>
  );
}

function Glances({ today, now, nights, runs, weighIns }) {
  const slept = nights.findLast((n) => n.sleepScore != null), resting = nights.findLast((n) => n.restingHeartRate != null), scale = weighIns?.at(-1);
  const km = runs?.reduce((n, r) => n + r.km, 0);
  const tiles = [
    slept && ['sleep', 'Sleep score', number(slept.sleepScore), [slept.sleepSeconds && `${duration(slept.sleepSeconds)} asleep`, on(slept.day, today)]],
    resting && ['heart', 'Resting heart rate', `${number(resting.restingHeartRate)} bpm`, [`4-week average ${number(average(nights, 'restingHeartRate'))}`, on(resting.day, today)]],
    now && ['load', 'Training status', words(now.trainingStatus) || '–', [on(now.day, today) || 'today']],
    runs && ['running', 'Running', `${number(km, 1)} km`, [`${runs.length} ${runs.length === 1 ? 'run' : 'runs'} in 4 weeks`]],
    scale && ['weight', 'Weight', `${number(scale.weightKg, 1)} kg`, [dayMonth(scale.day)]],
  ].filter(Boolean);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-4">
      {tiles.map(([topic, label, value, note]) => (
        <a key={topic} href={to(topic)} className="group block">
          <Card className="p-4 h-full group-hover:border-primary">
            <span className="flex justify-between text-sm text-text-muted">{label}<span aria-hidden="true">›</span></span>
            <span className="block text-2xl font-semibold mt-1">{value}</span>
            <span className="block text-xs text-text-muted mt-1">{note.filter(Boolean).join(' · ')}</span>
          </Card>
        </a>
      ))}
    </div>
  );
}
