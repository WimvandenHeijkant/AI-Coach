import { useApi } from './api.js';
import { ColumnChart, LineChart, TrendChart } from './charts.jsx';
import { dayMonth, daysBetween, monthName } from './dates.js';
import { duration, number, words } from './format.js';
import { average, axis, buckets, grainOf, perBucket, spanOf } from './period.js';
import { SectionHeader, usePeriod } from './PeriodBar.jsx';
import { against, None, Section, Tile } from './tiles.jsx';
import { Notice } from './ui.jsx';

const BAND = 'color-mix(in srgb, var(--chart-neutral) 35%, transparent)';
const pair = (low, high) => (low != null && high != null ? [low, high] : null);

// ── load ─────────────────────────────────────────────────────────────────
export function Load() {
  const control = usePeriod('3m');
  const { data, error } = useApi(`data/load?${control.query}`, 60000);
  return (
    <section className="space-y-4">
      <SectionHeader name="Training load" control={control} first={data?.firstDay} shown={data}>As Garmin calculates it, from heart rate during activities.</SectionHeader>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <LoadCharts {...data} open={control.open} />}
    </section>
  );
}

function LoadCharts({ from, to, today, balance, focus, exercise, nights, syncedFrom, open }) {
  const now = balance.at(-1), first = balance[0], span = spanOf(from, to);
  // Days, or weeks when there are too many. In between, only the first of a month gets a label.
  const grain = span <= 400 ? 'day' : 'week';
  const points = perBucket(buckets(from, to, grain), balance, ['acute', 'chronic', 'optimalLow', 'optimalHigh']).map((b, i, all) => ({
    key: b.key, title: b.title, values: { acute: b.acute, chronic: b.chronic }, band: pair(b.optimalLow, b.optimalHigh),
    label: span <= 31 ? b.label : span <= 100 ? (i % 7 === 0 ? b.label : null)
      : i && all[i - 1].key.slice(0, 7) !== b.key.slice(0, 7) ? `${monthName(b.key, 'short')}${span > 400 ? ` ${b.key.slice(2, 4)}` : ''}` : null,
  }));
  const slept = nights.findLast((n) => n.sleepScore != null), hrv = nights.findLast((n) => n.hrv != null);
  const night = (n) => (n.day === today ? 'Last night' : `Night to ${dayMonth(n.day)}`);
  return (
    <>
      {(now || slept || hrv) && (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {now && <>
            <Tile label="7-day load (acute)" value={number(now.acute)}>{now.optimalLow != null && `Optimal is ${number(now.optimalLow)} to ${number(now.optimalHigh)}`}</Tile>
            <Tile label="Long-term load (chronic)" value={number(now.chronic)}>{first !== now && `${number(first.chronic)} on ${dayMonth(first.day)}`}</Tile>
            <Tile label="Acute against chronic" value={number(now.ratio, 1)}>{words(now.loadStatus)}</Tile>
            <Tile label="Training status" value={words(now.trainingStatus) || '–'}>{now.day === today ? 'Today' : `On ${dayMonth(now.day)}`}</Tile>
          </>}
          {slept && <Tile label="Sleep score" value={number(slept.sleepScore)}>{night(slept)}{slept.sleepSeconds && `, ${duration(slept.sleepSeconds)} asleep`}</Tile>}
          {hrv && <Tile label="HRV" value={`${number(hrv.hrv)} ms`}>{night(hrv)}{hrv.hrvLow != null && `. Normal is ${number(hrv.hrvLow)} to ${number(hrv.hrvHigh)}`}</Tile>}
        </div>
      )}
      <div className="grid lg:grid-cols-2 gap-4">
        <Section title="7-day load against long-term load" hint="Above the optimal range you build up fast, below it you lose fitness.">
          {balance.length > 0 ? <LineChart data={points} label="Acute and chronic training load" band={{ label: 'Optimal for the 7-day load', color: BAND }}
            lines={[{ id: 'acute', label: '7-day load (acute)', color: 'var(--chart-2)' }, { id: 'chronic', label: 'Long-term load (chronic)', color: 'var(--chart-1)' }]} />
            : <None>No training load in this period, or not fetched yet.</None>}
        </Section>
        <ExerciseLoad {...{ from, to, exercise, syncedFrom, open }} />
        <Focus focus={focus} today={today} to={to} />
      </div>
    </>
  );
}

function ExerciseLoad({ from, to, exercise, syncedFrom, open }) {
  const per = grainOf(from, to), list = perBucket(buckets(from, to, per), exercise, []);
  const load = (rows, as) => rows.filter((e) => e.as === as).reduce((n, e) => n + e.load, 0);
  return (
    <Section title={`Exercise load per ${per}`} hint={`${number(load(exercise, 'training'))} from training and ${number(load(exercise, 'movement'))} from movement in this period.${syncedFrom > from ? ` Activities are in from ${dayMonth(syncedFrom)} ${syncedFrom.slice(0, 4)}.` : ''}`}>
      <ColumnChart label={`Exercise load per ${per}`} unit="" digits={0}
        groups={[[{ id: 'training', label: 'Training', color: 'var(--chart-1)' }, { id: 'movement', label: 'Movement', color: 'var(--chart-2)' }]]}
        data={list.map((b) => ({ ...b, values: { training: load(b.rows, 'training'), movement: load(b.rows, 'movement') } }))}
        onOpen={per === 'day' ? undefined : (d) => open(d.zoom)}
        details={(d) => (per === 'day' ? d.rows.filter((e) => e.load >= 1).map((e) => ({ label: e.name ?? words(e.sport), value: number(e.load) })) : [])} />
    </Section>
  );
}

const FOCUS = {
  anaerobic: ['Anaerobic', 'Short and very hard, such as sprints'],
  highAerobic: ['High aerobic', 'Tempo, threshold and VO2max'],
  lowAerobic: ['Low aerobic', 'Easy endurance and recovery'],
};
const VERDICT = { below: ['↓', 'Below target', 'text-warning'], within: ['✓', 'On target', 'text-success'], above: ['↑', 'Above target', 'text-warning'] };

function Focus({ focus, today, to }) {
  const hint = `Where the load of the 4 weeks until ${!focus || focus.day === today ? (to === today ? 'today' : dayMonth(to)) : dayMonth(focus.day)} came from. The grey area is the target for each.`;
  if (!focus) return <Section title="Load focus" hint={hint} className="lg:col-span-2"><None>{to === today ? 'Garmin has no load focus yet.' : 'The load focus of then has not been fetched yet, or Garmin has none.'}</None></Section>;
  const most = 1.05 * Math.max(1, ...focus.parts.flatMap((p) => [p.load ?? 0, p.targetHigh ?? 0])), at = (v) => `${100 * v / most}%`;
  return (
    <Section title="Load focus" hint={hint} className="lg:col-span-2">
      <div className="grid gap-4 lg:grid-cols-3 lg:gap-8">
        {focus.parts.map((p) => {
          const [name, meaning] = FOCUS[p.id], verdict = VERDICT[p.status];
          return (
            <div key={p.id}>
              <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                <span><strong className="font-medium">{name}</strong> <span className="text-xs text-text-muted">{meaning}</span></span>
                {verdict && <span className={`font-medium ${verdict[2]}`}><span aria-hidden="true">{verdict[0]}</span> {verdict[1]}</span>}
              </div>
              <div className="relative h-7 my-1 border-l border-border" aria-hidden="true">
                {p.targetLow != null && p.targetHigh != null && <div className="absolute inset-y-0 rounded-sm" style={{ left: at(p.targetLow), width: at(p.targetHigh - p.targetLow), background: BAND }} />}
                <div className="absolute inset-y-2 left-0 rounded-r bg-[var(--chart-1)]" style={{ width: at(p.load ?? 0) }} />
              </div>
              <div className="text-xs text-text-muted tabular-nums">Load <strong className="text-text">{number(p.load)}</strong>{p.targetLow != null && `, target ${number(p.targetLow)} to ${number(p.targetHigh)}`}</div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

// ── recovery ─────────────────────────────────────────────────────────────
export function Recovery() {
  const control = usePeriod('1w');
  const { data, error } = useApi(`data/recovery?${control.query}`, 60000);
  return (
    <section className="space-y-4">
      <SectionHeader name="Recovery" control={control} first={data?.firstDay} shown={data}>Sleep, heart rate variability (HRV) and resting heart rate, under the day you woke up.</SectionHeader>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <RecoveryCharts {...data} open={control.open} />}
    </section>
  );
}

function RecoveryCharts({ from, to, nights, before, open }) {
  const per = grainOf(from, to, { day: 100, week: 400 }), daily = per === 'day';
  const list = perBucket(buckets(from, to, per), nights, ['sleepScore', 'sleepSeconds', 'hrv', 'hrvWeek', 'hrvLow', 'hrvHigh']);
  const mean = (key) => average(nights, key), latest = nights.findLast((n) => n.hrvStatus);
  const each = daily ? 'night' : per, averaged = daily ? '' : ` Averaged per ${per}; select one to open it.`, select = daily ? undefined : (d) => open(d.zoom);
  const span = Math.max(daysBetween(from, to), 1), resting = nights.filter((n) => n.restingHeartRate != null);
  const asleep = mean('sleepSeconds'), slept = before.sleepSeconds, minutes = asleep != null && slept != null ? (asleep - slept) / 60 : null;
  const has = (key) => nights.some((n) => n[key] != null);
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Tile label="Sleep score, average" value={number(mean('sleepScore'))}>{against(mean('sleepScore'), before.sleepScore)}</Tile>
        <Tile label="Time asleep, average" value={duration(asleep)}>{against(minutes, minutes == null ? null : 0, ' min')}</Tile>
        <Tile label="HRV, average" value={has('hrv') ? `${number(mean('hrv'))} ms` : '–'}>{against(mean('hrv'), before.hrv, ' ms')}</Tile>
        <Tile label="Resting heart rate, average" value={resting.length ? `${number(mean('restingHeartRate'))} bpm` : '–'}>{against(mean('restingHeartRate'), before.restingHeartRate, ' bpm')}</Tile>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Section title="Sleep score" hint={`Out of 100. Garmin calls 80 and up good.${averaged}`}>
          {has('sleepScore') ? <ColumnChart label={`Sleep score per ${each}`} unit="" digits={0} groups={[[{ id: 'score', label: 'Sleep score', color: 'var(--chart-1)' }]]}
            data={list.map((n) => ({ ...n, values: { score: n.sleepScore } }))} onOpen={select}
            details={(d) => (d.sleepSeconds ? [{ label: 'asleep', value: duration(d.sleepSeconds) }] : [])} /> : <None>No sleep scores in this period, or not fetched yet.</None>}
        </Section>
        <Section title="Heart rate variability" hint={latest ? `Garmin’s verdict on ${dayMonth(latest.day)}: ${words(latest.hrvStatus).toLowerCase()}. It compares the 7-day average with your normal range.` : 'Milliseconds, average of the night.'}>
          {has('hrv') ? <LineChart label={`Heart rate variability per ${each}`} unit=" ms" band={{ label: 'Your normal range', color: BAND }}
            lines={daily ? [{ id: 'night', label: 'Night', color: 'var(--chart-3)', dots: list.length <= 31 }, { id: 'week', label: '7-day average', color: 'var(--chart-1)' }]
              : [{ id: 'night', label: `Average of the ${per}`, color: 'var(--chart-3)' }]}
            data={list.map((n) => ({ ...n, values: { night: n.hrv, week: n.hrvWeek }, band: pair(n.hrvLow, n.hrvHigh) }))} />
            : <None>No HRV in this period, or not fetched yet.</None>}
        </Section>
        <Section title="Time asleep" hint={`Hours per ${each}.${averaged}`}>
          {has('sleepSeconds') ? <ColumnChart label={`Hours asleep per ${each}`} unit=" h" groups={[[{ id: 'hours', label: 'Asleep', color: 'var(--chart-1)' }]]}
            data={list.map((n) => ({ ...n, values: { hours: n.sleepSeconds == null ? null : n.sleepSeconds / 3600 } }))} onOpen={select} /> : <None>No sleep in this period, or not fetched yet.</None>}
        </Section>
        <Section title="Resting heart rate" hint="Beats per minute per day, with the average of 7 days.">
          {resting.length > 1 ? <TrendChart months={axis(from, to)} window={7} color="var(--chart-2)" unit=" bpm" label="Resting heart rate" lineLabel="Average of 7 days" pointLabel="Day"
            points={resting.map((n) => ({ x: daysBetween(from, n.day) / span, value: n.restingHeartRate, title: `${dayMonth(n.day)} ${n.day.slice(0, 4)}` }))} />
            : <None>No measurements in this period, or not fetched yet.</None>}
        </Section>
      </div>
    </>
  );
}
