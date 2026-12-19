import { useState } from 'react';
import { useApi } from './api.js';
import { ColumnChart, LineChart } from './charts.jsx';
import { addDays, addMonths, dayMonth, days, monday, monthName, shortWeekday } from './dates.js';
import { duration, number, words } from './format.js';
import { Choice, Section, Tile } from './tiles.jsx';
import { Notice } from './ui.jsx';

const BAND = 'color-mix(in srgb, var(--chart-neutral) 35%, transparent)';
const RANGES = { '4 weeks': 28, '3 months': 91, '12 months': 365 };
const average = (list) => (list.length ? list.reduce((n, v) => n + v, 0) / list.length : null);

const None = ({ children }) => <p className="text-sm text-text-muted">{children}</p>;

export function LoadAndRecovery() {
  const { data, error } = useApi('data/load', 60000);
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <><Load {...data} /><Recovery {...data} /></>}
    </>
  );
}

// ── load ─────────────────────────────────────────────────────────────────
function Load({ today, balance, focus, exercise, nights, syncedFrom }) {
  const [range, setRange] = useState('3 months');
  const from = addDays(today, 1 - RANGES[range]);
  const byDay = new Map(balance.map((b) => [b.day, b])), now = balance.at(-1), before = byDay.get(addDays(today, -28));
  const slept = nights.findLast((n) => n.sleepScore != null), hrv = nights.findLast((n) => n.hrv != null);
  const night = (n) => (n.day === today ? 'Last night' : `Night to ${dayMonth(n.day)}`);
  const daily = days(from, today).map((d, i) => {
    const b = byDay.get(d);
    const label = range === '12 months' ? (d.endsWith('-01') ? monthName(d, 'short') : null) : i % 7 === 0 ? dayMonth(d) : null;
    return { key: d, label, title: `${shortWeekday(d)} ${dayMonth(d)}`, values: { acute: b?.acute, chronic: b?.chronic },
      band: b?.optimalLow != null && b.optimalHigh != null ? [b.optimalLow, b.optimalHigh] : null };
  });
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto"><h2 className="text-xl font-bold">Training load</h2>
          <p className="text-sm text-text-muted">As Garmin calculates it, from heart rate during activities.</p></div>
        <Choice label="Period for training load" options={Object.keys(RANGES)} value={range} onChange={setRange} />
      </div>
      {(now || slept || hrv) && (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {now && <>
          <Tile label="7-day load (acute)" value={number(now.acute)}>{now.optimalLow != null && `Optimal is ${number(now.optimalLow)} to ${number(now.optimalHigh)}`}</Tile>
          <Tile label="Long-term load (chronic)" value={number(now.chronic)}>{before?.chronic != null && `${number(before.chronic)} four weeks ago`}</Tile>
          <Tile label="Acute against chronic" value={number(now.ratio, 1)}>{words(now.loadStatus)}</Tile>
          <Tile label="Training status" value={words(now.trainingStatus) || '–'}>{now.day === today ? 'Today' : dayMonth(now.day)}</Tile>
          </>}
          {slept && <Tile label="Sleep score" value={number(slept.sleepScore)}>{night(slept)}{slept.sleepSeconds && `, ${duration(slept.sleepSeconds)} asleep`}</Tile>}
          {hrv && <Tile label="HRV" value={`${number(hrv.hrv)} ms`}>{night(hrv)}{hrv.hrvLow != null && `. Normal is ${number(hrv.hrvLow)} to ${number(hrv.hrvHigh)}`}</Tile>}
        </div>
      )}
      <div className="grid lg:grid-cols-2 gap-4">
        <Section title="7-day load against long-term load" hint="Above the optimal range you build up fast, below it you lose fitness.">
          {daily.some((d) => d.values.acute != null) ? <LineChart data={daily} label="Acute and chronic training load" band={{ label: 'Optimal for the 7-day load', color: BAND }}
            lines={[{ id: 'acute', label: '7-day load (acute)', color: 'var(--chart-2)' }, { id: 'chronic', label: 'Long-term load (chronic)', color: 'var(--chart-1)' }]} />
            : <None>No training load yet. It appears here once the Garmin sync has fetched it.</None>}
        </Section>
        <ExerciseLoad {...{ today, range, from, exercise, syncedFrom }} />
        <Focus focus={focus} />
      </div>
    </section>
  );
}

function ExerciseLoad({ today, range, from, exercise, syncedFrom }) {
  const per = { '4 weeks': 'day', '3 months': 'week', '12 months': 'month' }[range];
  let buckets;
  if (per === 'day') buckets = days(from, today).map((d) => ({ from: d, to: d, label: dayMonth(d), title: `${shortWeekday(d)} ${dayMonth(d)}` }));
  else if (per === 'week') buckets = Array.from({ length: 13 }, (_, i) => addDays(monday(today), 7 * (i - 12))).map((w) => ({ from: w, to: addDays(w, 6), label: dayMonth(w), title: `Week of ${dayMonth(w)}` }));
  else buckets = Array.from({ length: 12 }, (_, i) => addMonths(today, i - 11)).map((m) => ({ from: m, to: addDays(addMonths(m, 1), -1), label: monthName(m, 'short'), title: `${monthName(m)} ${m.slice(0, 4)}` }));
  return (
    <Section title={`Exercise load per ${per}`} hint={`The load of all activities of that ${per} together.${syncedFrom > buckets[0].from ? ` Activities are in from ${dayMonth(syncedFrom)} ${syncedFrom.slice(0, 4)}.` : ''}`}>
      <ColumnChart label={`Exercise load per ${per}`} unit="" digits={0}
        groups={[[{ id: 'training', label: 'Training', color: 'var(--chart-1)' }, { id: 'movement', label: 'Movement', color: 'var(--chart-2)' }]]}
        data={buckets.map((b) => {
          const list = exercise.filter((e) => e.day >= b.from && e.day <= b.to), of = (as) => list.filter((e) => e.as === as).reduce((n, e) => n + e.load, 0);
          return { ...b, key: b.from, list, values: { training: of('training'), movement: of('movement') } };
        })}
        details={(d) => (per === 'day' ? d.list.filter((e) => e.load >= 1).map((e) => ({ label: e.name ?? words(e.sport), value: number(e.load) })) : [])} />
    </Section>
  );
}

const FOCUS = {
  anaerobic: ['Anaerobic', 'Short and very hard, such as sprints'],
  highAerobic: ['High aerobic', 'Tempo, threshold and VO2max'],
  lowAerobic: ['Low aerobic', 'Easy endurance and recovery'],
};
const VERDICT = { below: ['↓', 'Below target', 'text-warning'], within: ['✓', 'On target', 'text-success'], above: ['↑', 'Above target', 'text-warning'] };

function Focus({ focus }) {
  const hint = 'Where the load of the last 4 weeks came from. The grey area is the target for each.';
  if (!focus) return <Section title="Load focus" hint={hint}><None>Garmin has no load focus yet.</None></Section>;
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
const NIGHTS = { '7 nights': 7, '4 weeks': 28, '3 months': 91, '12 months': 365 };
const mean = (list, key) => average(list.map((n) => n[key]).filter((v) => v != null));
// A year of nights does not fit in a chart: one point per week, the average of its nights.
const perWeek = (list) => [...new Set(list.map((n) => monday(n.day)))].map((w) => {
  const nights = list.filter((n) => monday(n.day) === w);
  return { day: w, ...Object.fromEntries(['sleepScore', 'sleepSeconds', 'hrv', 'hrvLow', 'hrvHigh'].map((k) => [k, mean(nights, k)])) };
});

function Recovery({ today, nights }) {
  const [range, setRange] = useState('7 nights');
  const count = NIGHTS[range], byDay = new Map(nights.map((n) => [n.day, n]));
  const list = days(addDays(today, 1 - count), today).map((d) => ({ day: d, ...byDay.get(d) }));
  const weekly = range === '12 months', shown = weekly ? perWeek(list) : list;
  const base = (n) => ({ key: n.day, title: weekly ? `Week of ${dayMonth(n.day)} ${n.day.slice(0, 4)}` : `Night to ${shortWeekday(n.day)} ${dayMonth(n.day)}`, label: count === 7 ? shortWeekday(n.day) : dayMonth(n.day) });
  const scores = list.map((n) => n.sleepScore).filter((v) => v != null), latest = list.findLast((n) => n.hrvStatus);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto"><h2 className="text-xl font-bold">Recovery</h2>
          <p className="text-sm text-text-muted">Sleep and heart rate variability (HRV) of the same nights, {weekly ? 'averaged per week' : 'under the day you woke up'}.</p></div>
        <Choice label="Period for recovery" options={Object.keys(NIGHTS)} value={range} onChange={setRange} />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Section title="Sleep score" hint={scores.length ? `${number(average(scores))} on average. Garmin calls 80 and up good.` : 'Out of 100.'}>
          {scores.length ? <ColumnChart label={`Sleep score per ${weekly ? 'week' : 'night'}`} unit="" digits={0} groups={[[{ id: 'score', label: 'Sleep score', color: 'var(--chart-1)' }]]}
            data={shown.map((n) => ({ ...base(n), seconds: n.sleepSeconds, values: { score: n.sleepScore } }))}
            details={(d) => (d.seconds ? [{ label: 'asleep', value: duration(d.seconds) }] : [])} /> : <None>No sleep in these nights yet.</None>}
        </Section>
        <Section title="Heart rate variability" hint={latest ? `Garmin’s verdict: ${words(latest.hrvStatus).toLowerCase()}. It compares the 7-day average with your normal range.` : 'Milliseconds, average of the night.'}>
          {list.some((n) => n.hrv != null) ? <LineChart label={`Heart rate variability per ${weekly ? 'week' : 'night'}`} unit=" ms" band={{ label: 'Your normal range', color: BAND }}
            lines={weekly ? [{ id: 'night', label: 'Average of the week', color: 'var(--chart-3)' }]
              : [{ id: 'night', label: 'Night', color: 'var(--chart-3)', dots: count <= 28 }, { id: 'week', label: '7-day average', color: 'var(--chart-1)' }]}
            data={shown.map((n) => ({ ...base(n), values: { night: n.hrv, week: n.hrvWeek }, band: n.hrvLow != null && n.hrvHigh != null ? [n.hrvLow, n.hrvHigh] : null }))} />
            : <None>No HRV in these nights yet.</None>}
        </Section>
      </div>
    </section>
  );
}
