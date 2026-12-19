// Training load in four tabs: the balance, each activity, the focus and the training status.
import { useState } from 'react';
import { useApi } from './api.js';
import { ColumnChart, LineChart } from './charts.jsx';
import { RecordsDialog } from './DataPages.jsx';
import { dayMonth, monthName, shortWeekday } from './dates.js';
import { duration, number, words } from './format.js';
import { Icon, sportColor, sportIcon } from './icons.jsx';
import { buckets, grainOf, perBucket, spanOf } from './period.js';
import { SectionHeader, usePeriod } from './PeriodBar.jsx';
import { None, Section, Tile } from './tiles.jsx';
import { Button, Card, Notice } from './ui.jsx';
import { Dot, EFFORTS, FocusBars, OptimalRange, StatusLegend, statusName, StatusStrip, stretches } from './visuals.jsx';

const TABS = { balance: 'Training load', exercise: 'Exercise load', focus: 'Load focus', status: 'Training status' };

export function Load({ tab }) {
  const control = usePeriod('4w'), current = TABS[tab] ? tab : 'balance';
  const { data, error } = useApi(`data/load?${control.query}`, 60000);
  const Tab = { balance: Balance, exercise: Exercise, focus: Focus, status: Status }[current];
  return (
    <section className="space-y-4">
      <SectionHeader name="Load" control={control} first={data?.firstDay} shown={data}>As Garmin calculates it, from heart rate during activities.</SectionHeader>
      <nav aria-label="Load" className="flex overflow-x-auto border-b border-border">
        {Object.entries(TABS).map(([id, name]) => <a key={id} href={`#dashboard/load/${id}`} aria-current={id === current ? 'page' : undefined}
          className={`px-4 py-2.5 text-sm whitespace-nowrap border-b-2 ${id === current ? 'border-text font-semibold' : 'border-transparent text-text-muted hover:text-text'}`}>{name}</a>)}
      </nav>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <Tab {...data} open={control.open} />}
    </section>
  );
}

// Days, or weeks when there are too many. In between, only the first of a month gets a label.
export function BalanceChart({ from, to, balance, table }) {
  const span = spanOf(from, to);
  const points = perBucket(buckets(from, to, span <= 400 ? 'day' : 'week'), balance, ['acute', 'chronic', 'optimalLow', 'optimalHigh']).map((b, i, all) => ({
    key: b.key, title: b.title, values: { acute: b.acute, chronic: b.chronic }, band: b.optimalLow != null && b.optimalHigh != null ? [b.optimalLow, b.optimalHigh] : null,
    label: span <= 31 ? b.label : span <= 100 ? (i % 7 === 0 ? b.label : null)
      : i && all[i - 1].key.slice(0, 7) !== b.key.slice(0, 7) ? `${monthName(b.key, 'short')}${span > 400 ? ` ${b.key.slice(2, 4)}` : ''}` : null,
  }));
  if (!balance.length) return <None>No training load in this period, or not fetched yet.</None>;
  return <LineChart data={points} zero label="Acute and chronic training load" table={table} band={{ label: 'Optimal range', color: 'var(--optimal)' }}
    lines={[{ id: 'chronic', label: 'Long-term load (chronic)', color: 'var(--chart-1)' }, { id: 'acute', label: '7-day load (acute)', color: 'var(--ia-text)', dots: span <= 31 }]} />;
}

const MEANING = {
  low: 'Your 7-day load is below the optimal range. That is fine for a rest week; for longer you lose fitness.',
  optimal: 'Your 7-day load is in the optimal range to maintain or improve your fitness.',
  high: 'Your 7-day load is above the optimal range. You are building up fast.',
  very_high: 'Your 7-day load is far above the optimal range. The risk of injury is higher.',
};

function Balance({ from, to, today, balance }) {
  const now = balance.at(-1), first = balance[0];
  return (
    <>
      <Section title="7-day load against long-term load">
        <div className="mt-3"><BalanceChart {...{ from, to, balance }} /></div>
        {now && <div className="text-center mt-4">
          <p className="text-2xl font-semibold">{number(now.acute)}{now.loadStatus && ` – ${words(now.loadStatus)}`}</p>
          {MEANING[now.loadStatus] && <p className="text-sm text-text-muted mt-1">{MEANING[now.loadStatus]}</p>}
        </div>}
      </Section>
      {now && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Tile label="7-day load (acute)" value={number(now.acute)}>{now.day === today ? 'Today' : `On ${dayMonth(now.day)}`}</Tile>
          <Tile label="Long-term load (chronic)" value={number(now.chronic)}>{first !== now && `${number(first.chronic)} on ${dayMonth(first.day)}`}</Tile>
          <Tile label="Load ratio" value={number(now.ratio, 1)}>Acute divided by chronic</Tile>
          <Tile label="Optimal range" value={now.optimalLow == null ? '–' : `${number(now.optimalLow)}–${number(now.optimalHigh)}`}>For the 7-day load</Tile>
        </div>
      )}
    </>
  );
}

const BENEFITS = { aerobic_base: 'Base', vo2max: 'VO₂ max' };
const KINDS = [...Object.entries(EFFORTS).map(([id, { label, color }]) => ({ id, label, color })).reverse(), { id: 'unknown', label: 'Unknown', color: 'var(--chart-neutral)' }];

function Exercise({ from, to, exercise, syncedFrom, open }) {
  const [shown, setShown] = useState(10), [record, setRecord] = useState(null);
  const per = grainOf(from, to), list = perBucket(buckets(from, to, per), exercise, []);
  const load = (rows, test) => rows.filter(test).reduce((n, e) => n + e.load, 0);
  const latest = exercise.toReversed();
  return (
    <>
      <Section title={`Load per ${per}`} hint={`${number(load(exercise, (e) => e.as === 'training'))} from training and ${number(load(exercise, (e) => e.as === 'movement'))} from movement in this period.${per === 'day' ? '' : ` Select a ${per} to open it.`}${syncedFrom > from ? ` Activities are in from ${dayMonth(syncedFrom)} ${syncedFrom.slice(0, 4)}.` : ''}`}>
        <ColumnChart label={`Exercise load per ${per}`} unit="" digits={0} groups={[KINDS]}
          data={list.map((b) => ({ ...b, values: Object.fromEntries(KINDS.map((k) => [k.id, load(b.rows, (e) => e.effort === k.id)])) }))}
          onOpen={per === 'day' ? undefined : (d) => open(d.zoom)}
          details={(d) => (per === 'day' ? d.rows.filter((e) => e.load >= 1).map((e, i) => ({ label: `${e.name ?? words(e.sport)}${'\u200b'.repeat(i)}`, value: number(e.load) })) : [])} />
      </Section>
      <Card className="divide-y divide-border overflow-hidden">
        {latest.slice(0, shown).map((e) => (
          <button key={`${e.source} ${e.id}`} type="button" onClick={() => setRecord(e)} className="w-full flex items-center gap-4 px-4 py-3 text-left hover:bg-surface-raised">
            <Icon name={sportIcon(e.sport)} color={sportColor(e.sport)} className="w-6 h-6" />
            <span className="min-w-0 flex-1"><span className="block font-medium">{shortWeekday(e.day)} {dayMonth(e.day)} <span className="font-normal text-text-muted">{e.name}</span></span>
              <span className="block text-sm text-text-muted">{[e.km > 0 ? `${number(e.km, 1)} km` : duration(e.seconds), `Load ${number(e.load)}`, e.benefit && `Benefit: ${BENEFITS[e.benefit] ?? words(e.benefit)}`, e.as === 'movement' && 'Movement'].filter(Boolean).join(' · ')}</span></span>
            <span aria-hidden="true" className="text-text-muted text-xl">›</span>
          </button>
        ))}
        {!latest.length && <p className="p-4"><None>No activities in this period.</None></p>}
      </Card>
      {latest.length > shown && <div className="text-center"><Button onClick={() => setShown(shown + 30)}>Show more</Button></div>}
      {record && <RecordsDialog title={record.name ?? 'Activity'} source={record.source} id={record.id} onClose={() => setRecord(null)} />}
    </>
  );
}

const ADVICE = {
  anaerobic_shortage: 'A few very intense, anaerobic sessions would help your speed.',
  aerobic_high_shortage: 'More tempo, threshold or VO2 max work would help your endurance at speed.',
  aerobic_low_shortage: 'More easy endurance would help you recover and build a base.',
};
function Focus({ focus, today, to }) {
  if (!focus) return <Section title="Load focus"><None>{to === today ? 'Garmin has no load focus yet.' : 'The load focus of then has not been fetched yet, or Garmin has none.'}</None></Section>;
  return (
    <Card className="p-4 sm:p-6">
      <p className="text-sm text-text-muted">4 weeks until {focus.day === today ? 'today' : dayMonth(focus.day)}</p>
      <h3 className="text-2xl font-semibold mt-1">{words(focus.feedback) || 'Load focus'}</h3>
      {ADVICE[focus.feedback] && <p className="text-text-muted mt-1">{ADVICE[focus.feedback]}</p>}
      <div className="my-6"><FocusBars parts={focus.parts} names /></div>
      <OptimalRange />
    </Card>
  );
}

function Status({ balance, today }) {
  const list = stretches(balance).reverse(), now = list[0];
  if (!now) return <Section title="Training status"><None>No training status in this period, or not fetched yet.</None></Section>;
  return (
    <>
      <Card className="p-4 sm:p-6 space-y-4">
        <div><p className="text-2xl font-semibold flex items-center gap-3"><Dot status={now.status} /> {statusName(now.status)}</p>
          <p className="text-sm text-text-muted mt-1">{now.to === today ? `Since ${dayMonth(now.from)}` : `${dayMonth(now.from)} – ${dayMonth(now.to)}`}</p></div>
        <StatusStrip balance={balance} className="h-6" />
        <StatusLegend balance={balance} />
      </Card>
      <Card className="divide-y divide-border">
        {list.slice(0, 40).map((s) => <p key={s.from} className="flex items-center gap-3 px-4 py-3"><Dot status={s.status} /><span className="flex-1">{statusName(s.status)}</span>
          <span className="text-sm text-text-muted tabular-nums">{s.days === 1 ? dayMonth(s.from) : `${dayMonth(s.from)} – ${dayMonth(s.to)}`} · {s.days} {s.days === 1 ? 'day' : 'days'}</span></p>)}
      </Card>
    </>
  );
}
