// The main page, in the manner of Garmin Connect: what is next, what matters now, and the rest at a glance.
// Every card opens a page with the details.
import { useEffect } from 'react';
import { useApi } from './api.js';
import { addDays, dayMonth, daysBetween, shortWeekday } from './dates.js';
import { CoachCard } from './Coach.jsx';
import { activityLink } from './DataPages.jsx';
import { duration, number, words } from './format.js';
import { Icon, sportColor, sportIcon } from './icons.jsx';
import { BalanceChart, Load } from './Load.jsx';
import { Battery, Intensity, Steps } from './Metrics.jsx';
import { localToday } from './period.js';
import { byCoach, legendOf, Planning, PlanLegend, PlanMark, totals, within } from './Planning.jsx';
import { Hrv, HrvChart, RestingHeartRate, Sleep } from './Recovery.jsx';
import { Running } from './Running.jsx';
import { Card, Notice } from './ui.jsx';
import { Dot, FocusBars, HRV, hrvKind, HrvMark, Hypnogram, OptimalRange, Ring, statusName, StatusStrip, stretches, workText } from './visuals.jsx';
import { Weight } from './Weight.jsx';

const DETAILS = {
  load: ['Load', Load], hrv: ['HRV', Hrv], plan: ['Planned and done', Planning], sleep: ['Sleep', Sleep], battery: ['Body Battery', Battery],
  heart: ['Resting heart rate', RestingHeartRate], intensity: ['Intensity minutes', Intensity], steps: ['Steps', Steps], running: ['Running', Running], weight: ['Weight', Weight],
};
const to = (...path) => `#${['dashboard', ...path].join('/')}`;
const isDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));

export default function DashboardPage({ path: [topic, part] }) {
  if (!DETAILS[topic]) return <Overview />;
  const start = isDay(part) ? part : undefined;
  return <Detail key={`${topic} ${start}`} topic={topic} start={start} tab={part} />;
}

function Detail({ topic, ...props }) {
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
      <Topic {...props} />
    </div>
  );
}

// ── overview ─────────────────────────────────────────────────────────────
function Overview() {
  const today = localToday(), from = addDays(today, -27), query = `from=${from}&to=${today}`;
  const load = useApi(`data/load?${query}`, 60000), recovery = useApi(`data/recovery?${query}`, 60000);
  const home = useApi('data/home', 60000), weight = useApi('data/weight', 60000);
  const balance = load.data?.balance ?? [], now = balance.at(-1), nights = recovery.data?.nights ?? [];
  const hrv = nights.findLast((n) => n.hrvWeek != null) ?? nights.findLast((n) => n.hrv != null);
  const error = load.error ?? recovery.error ?? home.error ?? weight.error;
  return (
    <div className="space-y-8">
      <h1 className="sr-only">Dashboard</h1>
      {error && <Notice tone="danger">{error}</Notice>}
      <CoachCard />
      {home.data && <Next {...home.data} />}
      <Group title="In focus">
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="flex flex-col gap-4 min-w-0 lg:*:flex-1">
            <Focus topic="load" icon="load" title="7-day load against long-term load" value={now && `${number(now.acute)} / ${number(now.chronic)}`}
              note={now && [words(now.loadStatus), now.ratio != null && `ratio ${number(now.ratio, 1)}`, on(now.day, today)]}>
              {load.data && <BalanceChart from={from} to={today} balance={balance} table={false} />}
            </Focus>
            <Focus topic="hrv" icon="hrv" color="var(--mark-bad)" title="HRV status" value={hrv && <span className="inline-flex items-center gap-2"><HrvMark status={hrv.hrvStatus} /> {HRV[hrvKind(hrv.hrvStatus)].label}</span>}
              note={hrv && [hrv.hrvWeek != null && `${number(hrv.hrvWeek)} ms 7-day average`, hrv.hrv != null && `${number(hrv.hrv)} ms ${hrv.day === today ? 'last night' : `on ${dayMonth(hrv.day)}`}`]}>
              {recovery.data && <HrvChart from={from} to={today} nights={nights} table={false} />}
            </Focus>
          </div>
          <div className="flex flex-col gap-4 min-w-0 lg:*:last:flex-1">
            <TrainingStatus {...{ today, balance, now, hrv }} focus={home.data?.focus} vo2max={home.data?.vo2max} />
            <PlanDays today={today} />
          </div>
        </div>
      </Group>
      {home.data && <Glances {...home.data} nights={nights} weighIns={weight.data?.weighIns} />}
      {home.data && <LastDays {...home.data.last7} />}
    </div>
  );
}
const on = (day, today) => day !== today && `on ${dayMonth(day)}`;
const Group = ({ title, children }) => <section className="space-y-3"><h2 className="text-xl font-bold">{title}</h2>{children}</section>;

// The whole card opens the details; the title is the link for keyboards and screen readers.
const opens = (href) => ({ onClick: (e) => { if (!e.target.closest('a')) window.location.hash = href; } });
const Title = ({ href, icon, color, children }) => (
  <h3 className="flex items-center gap-2.5"><Icon name={icon} color={color} /><a href={href} className="hover:underline flex-1">{children}</a><span aria-hidden="true" className="text-text-muted">›</span></h3>
);
function Focus({ topic, icon, color, title, value, note, children }) {
  return (
    <div className="cursor-pointer min-w-0 group" {...opens(to(topic))}>
      <Card className="p-4 sm:p-5 h-full min-h-80 group-hover:ring-1 ring-primary">
        <Title href={to(topic)} {...{ icon, color }}>{title}</Title>
        <p className="mb-3 mt-3 min-h-8"><span className="text-2xl font-semibold mr-2">{value}</span> <span className="text-sm text-text-muted">{note?.filter(Boolean).join(' · ')}</span></p>
        {children}
      </Card>
    </div>
  );
}

const when = (day, today) => ({ 0: 'Today', 1: 'Tomorrow' }[daysBetween(today, day)] ?? `${shortWeekday(day)} ${dayMonth(day)}`);
const Badge = ({ children }) => <span className="px-2.5 py-1 rounded bg-surface-raised text-xs uppercase tracking-wide">{children}</span>;

// What was done today, and the next day with something planned.
function Next({ today, done, next }) {
  const items = [...done.filter((e) => e.status !== 'movement').map((e) => ({ e, badge: 'Done', day: today, href: activityLink(e.activities[0]), text: sum(e.activities) })),
    ...next.map((e) => ({ e, badge: byCoach(e) ? 'AI Coach' : e.own ? 'Your plan' : 'Workout', day: e.day, text: [e.plannedSeconds && duration(e.plannedSeconds), e.note].filter(Boolean).join(' · ') || 'Planned' }))];
  if (!items.length) return null;
  return (
    <Group title="Today and next">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map(({ e, badge, day, text, href }, i) => (
          <a key={i} href={href ?? to('plan', day)} className="group">
            <Card className="p-4 h-full group-hover:ring-1 ring-primary">
              <p className="flex gap-2 mb-3"><Badge>{badge}</Badge><Badge>{when(day, today)}</Badge></p>
              <p className="flex items-center gap-4"><span className="w-12 h-12 rounded-full bg-surface-raised grid place-items-center shrink-0"><Icon name={sportIcon(e.sport)} color={sportColor(e.sport)} className="w-7 h-7" /></span>
                <span className="min-w-0"><span className="block text-lg font-semibold leading-snug break-words">{e.name}</span><span className="block text-sm text-text-muted">{text}</span></span></p>
            </Card>
          </a>
        ))}
      </div>
    </Group>
  );
}
const sum = (activities, planned) => {
  const total = (key) => activities.reduce((n, a) => n + (a[key] ?? 0), 0), km = total('km');
  return [km > 0 && `${number(km, 1)} km`, `${duration(total('seconds'))}${planned ? ` of ${duration(planned)}` : ''}`, total('load') >= 1 && `load ${number(total('load'))}`].filter(Boolean).join(' · ');
};

function TrainingStatus({ today, balance, now, hrv, focus, vo2max }) {
  const current = stretches(balance).at(-1);
  const facts = [vo2max && [number(vo2max.value), 'VO₂ max'], now && [words(now.loadStatus) || '–', 'Load'], hrv && [HRV[hrvKind(hrv.hrvStatus)].label, 'HRV status']].filter(Boolean);
  return (
    <div className="cursor-pointer group min-w-0" {...opens(to('load', 'status'))}>
      <Card className="h-full flex flex-col group-hover:ring-1 ring-primary">
        <div className="p-4 sm:p-5 flex-1">
          <Title href={to('load', 'status')} icon="status" color="var(--effort-anaerobic)">Training status</Title>
          {current ? <div className="flex justify-between gap-4 mt-5">
            <div><p className="text-2xl font-semibold flex items-center gap-3"><Dot status={current.status} />{statusName(current.status)}</p>
              {focus?.feedback && <p className="mt-2">Load focus: {words(focus.feedback).toLowerCase()}</p>}
              <p className="mt-1 text-sm text-text-muted">{current.to === today ? `Since ${dayMonth(current.from)}` : `On ${dayMonth(current.to)}`}</p></div>
            <dl className="space-y-3 w-28 shrink-0">{facts.map(([value, label]) => <div key={label} className="flex flex-col-reverse"><dt className="text-sm text-text-muted">{label}</dt><dd className="text-lg leading-tight">{value}</dd></div>)}</dl>
          </div> : <p className="mt-4 text-sm text-text-muted">No training status yet.</p>}
        </div>
        {current && <div className="border-t border-border p-4 sm:px-5"><StatusStrip balance={balance} /><p className="text-sm text-text-muted mt-2">Last 4 weeks</p></div>}
      </Card>
    </div>
  );
}

// The last 10 days, the latest first: what was planned next to what was done.
const LISTED = ['done', 'missed', 'planned', 'extra', 'skipped', 'other', 'unknown'];
function PlanDays({ today }) {
  const first = addDays(today, -9);
  const { data, error } = useApi(`data/planning?from=${first}&to=${today}`, 60000);
  const entries = (data?.entries ?? []).filter((e) => LISTED.includes(e.status)), all = totals(entries), due = all.completed + all.missed, partly = entries.filter((e) => e.share && e.share < 0.8).length;
  return (
    <Card className="p-4 sm:p-5 min-h-80 min-w-0">
      <Title href={to('plan')} icon="plan" color="var(--chart-1)">Plan vs actual, last 10 days</Title>
      {error && <Notice tone="danger" className="mt-2">{error}</Notice>}
      {data && <>
        <p className="mt-3 mb-2"><span className="text-2xl font-semibold mr-2">{due ? `${all.completed} of ${due}` : 'No plan'}</span> <span className="text-sm text-text-muted">{[due > 0 && 'planned sessions done', partly > 0 && `${partly} partly`, all.extras > 0 && `${all.extras} extra`].filter(Boolean).join(' · ')}</span></p>
        <div className="divide-y divide-border text-sm">
          {Array.from({ length: 10 }, (_, i) => addDays(today, -i)).map((day) => {
            const list = within(entries, day, day), moved = data.entries.some((e) => e.day === day && e.status === 'movement');
            return (
              <div key={day} className="flex gap-3 py-1.5 cursor-pointer hover:bg-surface-raised" {...opens(to('plan', day))}>
                <a href={to('plan', day)} className="w-20 shrink-0 hover:underline whitespace-nowrap">{shortWeekday(day)} <span className="text-text-muted">{dayMonth(day)}</span></a>
                <div className="flex-1 min-w-0 space-y-1">
                  {list.map((e, i) => <PlanLine key={i} entry={e} />)}
                  {!list.length && <span className="text-text-muted">{moved ? 'Only movement' : 'Rest'}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <PlanLegend {...legendOf(entries, LISTED)} />
      </>}
    </Card>
  );
}
function PlanLine({ entry: e }) {
  const planned = e.status !== 'extra', activity = e.activities[0];
  const done = e.activities.length > 0 ? sum(e.activities, e.plannedSeconds) : e.status === 'done' ? 'done' : null;
  return (
    <div className="flex gap-2 min-w-0">
      <PlanMark entry={e} className="w-3.5 shrink-0 text-center" />
      <span className="min-w-0 flex-1 sm:flex sm:gap-3">
        <span className={`block truncate sm:flex-1 ${e.status === 'missed' || e.status === 'skipped' ? 'text-text-muted' : ''}`}>{activity ? <a href={activityLink(activity)} className="hover:underline">{e.name}</a> : e.name}{e.work?.planned > 0 && <span className="block whitespace-normal text-xs text-text-muted">{workText(e.work)}</span>}</span>
        <span className="block sm:text-right text-text-muted tabular-nums sm:whitespace-nowrap">{done ? <span className="text-text">{done}{e.share ? <b className="font-semibold"> · {number(e.share * 100)}%</b> : null}</span> : planned && e.plannedSeconds ? `${duration(e.plannedSeconds)} planned` : null}</span>
      </span>
    </div>
  );
}

// ── at a glance ──────────────────────────────────────────────────────────
const Glance = ({ topic, part, icon, color, label, children, foot }) => (
  <a href={to(...[topic, part].filter(Boolean))} className="group block min-w-0">
    <Card className="p-4 h-full flex flex-col group-hover:ring-1 ring-primary">
      <span className="flex items-center gap-2 text-sm"><Icon name={icon} color={color} />{label}</span>
      <div className="flex-1 flex flex-col justify-center py-4">{children}</div>
      <div className="text-xs text-text-muted">{foot}</div>
    </Card>
  </a>
);
const Big = ({ children, note }) => <p><span className="block text-2xl font-semibold">{children}</span>{note && <span className="block text-sm text-text-muted">{note}</span>}</p>;

function Glances({ today, focus, sleep, day, intensity, last7, nights, weighIns }) {
  const resting = nights.findLast((n) => n.restingHeartRate != null), scale = weighIns?.at(-1), asOf = day && day.day !== today && `On ${dayMonth(day.day)}`;
  return (
    <Group title="At a glance">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {focus && <Glance topic="load" part="focus" icon="focus" label="Load focus" foot={<OptimalRange />}>
          <p className="text-xl font-semibold mb-4 leading-tight">{words(focus.feedback) || 'Load focus'}</p><FocusBars parts={focus.parts} />
        </Glance>}
        {sleep && <Glance topic="sleep" icon="sleep" color="var(--sleep-light)" label="Sleep score" foot={sleep.day !== today && `Night to ${dayMonth(sleep.day)}`}>
          <div className="flex justify-between items-end mb-3"><span className="text-2xl font-semibold">{number(sleep.score)}</span><span className="text-sm">{duration(sleep.asleep)}</span></div>
          {sleep.stages && <Hypnogram stages={sleep.stages} />}
        </Glance>}
        {day?.battery != null && <Glance topic="battery" icon="battery" color="var(--chart-1)" label="Body Battery" foot={[`+${number(day.charged)} charged · −${number(day.drained)} drained`, asOf].filter(Boolean).join(' · ')}>
          <Ring value={day.battery} most={100} gap={0.2} color="var(--chart-1)"><span className="text-2xl font-semibold">{number(day.battery)}</span></Ring>
        </Glance>}
        {intensity.minutes != null && <Glance topic="intensity" icon="intensity" color="var(--effort-high)" label="Intensity minutes" foot="This week, from Monday">
          <Ring value={intensity.minutes} most={intensity.goal || 150} color="var(--mark-good)"><span className="text-2xl font-semibold">{number(intensity.minutes)}</span><span className="text-xs text-text-muted">of {number(intensity.goal || 150)}</span></Ring>
        </Glance>}
        {day?.steps != null && <Glance topic="steps" icon="steps" color="var(--chart-1)" label="Steps" foot={asOf || 'Today'}>
          <Ring value={day.steps} most={day.stepGoal || 10000} color="var(--chart-1)"><span className="text-xl font-semibold">{number(day.steps)}</span><span className="text-xs text-text-muted">of {number(day.stepGoal || 10000)}</span></Ring>
        </Glance>}
        {resting && <Glance topic="heart" icon="heart" color="var(--mark-bad)" label="Resting heart rate" foot={resting.day === today ? 'Today' : `On ${dayMonth(resting.day)}`}>
          <Big note={last7.restingHeartRate != null && `${number(last7.restingHeartRate)} bpm 7-day average`}>{number(resting.restingHeartRate)} bpm</Big>
        </Glance>}
        {scale && <Glance topic="weight" icon="weight" color="var(--chart-3)" label="Weight" foot={dayMonth(scale.day)}><Big>{number(scale.weightKg, 1)} kg</Big></Glance>}
      </div>
    </Group>
  );
}

const KINDS = { runs: ['Run', 'Runs', ['running']], rides: ['Ride', 'Rides', ['load', 'exercise']], swims: ['Swim', 'Swims', ['load', 'exercise']], walks: ['Walk', 'Walks', ['load', 'exercise']], workouts: ['Workout', 'Workouts', ['load', 'exercise']] };
function LastDays({ kinds, sleepScore, sleepSeconds, steps }) {
  const rows = [
    ...kinds.map((k) => [sportIcon(k.id), sportColor(k.id), `${k.count} ${KINDS[k.id][k.count === 1 ? 0 : 1]}`, k.km > 0 && k.id !== 'workouts' ? `${number(k.km, 1)} km` : duration(k.seconds), KINDS[k.id][2]]),
    sleepScore != null && ['sleep', 'var(--sleep-light)', 'Sleep score', `${number(sleepScore)} avg / ${duration(sleepSeconds)} avg`, ['sleep']],
    steps != null && ['steps', 'var(--chart-1)', 'Steps', `${number(steps)} avg`, ['steps']],
  ].filter(Boolean);
  return (
    <Group title="Last 7 days">
      <Card className="divide-y divide-border overflow-hidden">
        {rows.map(([icon, color, label, value, path]) => (
          <a key={label} href={to(...path)} className="flex items-center gap-4 px-4 py-3 hover:bg-surface-raised"><Icon name={icon} color={color} className="w-6 h-6" /><span className="w-1/2 sm:w-1/3">{label}</span><span className="tabular-nums">{value}</span></a>
        ))}
      </Card>
    </Group>
  );
}
