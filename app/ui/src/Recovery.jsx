// Sleep, heart rate variability and resting heart rate, a page each.
import { useState } from 'react';
import { useApi } from './api.js';
import { ColumnChart, LineChart, TrendChart } from './charts.jsx';
import { dayMonth, daysBetween, shortWeekday } from './dates.js';
import { duration, number, words } from './format.js';
import { average, axis, buckets, grainOf, perBucket } from './period.js';
import { SectionHeader, usePeriod } from './PeriodBar.jsx';
import { against, None, Section, Tile } from './tiles.jsx';
import { Button, Card, Notice } from './ui.jsx';
import { HRV, hrvKind, HrvMark, Hypnogram } from './visuals.jsx';

const BAND = 'color-mix(in srgb, var(--chart-neutral) 35%, transparent)';
const pair = (low, high) => (low != null && high != null ? [low, high] : null);

// ── recovery ─────────────────────────────────────────────────────────────
// One page per measurement. `children` gets the answer, with what the charts share.
function Nightly({ name, hint, children }) {
  const control = usePeriod('4w');
  const { data, error } = useApi(`data/recovery?${control.query}`, 60000);
  const shared = () => {
    const { from, to, nights } = data, per = grainOf(from, to, { day: 100, week: 400 }), daily = per === 'day';
    return { ...data, per, daily, each: daily ? 'night' : per, averaged: daily ? '' : ` Averaged per ${per}; select one to open it.`,
      list: perBucket(buckets(from, to, per), nights, ['sleepScore', 'sleepSeconds']), select: daily ? undefined : (d) => control.open(d.zoom),
      mean: (key) => average(nights, key), has: (key) => nights.some((n) => n[key] != null) };
  };
  return (
    <section className="space-y-4">
      <SectionHeader name={name} control={control} first={data?.firstDay} shown={data}>{hint}</SectionHeader>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && children(shared())}
    </section>
  );
}
const ends = (rows, key) => rows.filter((r) => r[key] != null).reduce(([low, high], r) => [!low || r[key] < low[key] ? r : low, !high || r[key] > high[key] ? r : high], []);
// The lowest and the highest of the period, with their days.
function Extremes({ rows, of, name, show, low = 'Lowest', high = 'Highest' }) {
  const [least, most] = ends(rows, of);
  return [[low, least], [high, most]].map(([label, r]) => <Tile key={label} label={`${label} ${name}`} value={r ? show(r[of]) : '–'}>{r && `${dayMonth(r.day)} ${r.day.slice(0, 4)}`}</Tile>);
}

// Garmin judges the 7-day average; the nights themselves are the dashed line.
export function HrvChart({ from, to, nights, table, overnight = true }) {
  const per = grainOf(from, to, { day: 100, week: 400 }), daily = per === 'day';
  const list = perBucket(buckets(from, to, per), nights, ['hrv', 'hrvWeek', 'hrvLow', 'hrvHigh']);
  if (!nights.some((n) => n.hrv != null)) return <None>No HRV in this period, or not fetched yet.</None>;
  const lines = [daily ? { id: 'week', label: '7-day average', mark: (d) => HRV[hrvKind(d.rows[0]?.hrvStatus)] } : { id: 'week', label: '7-day average', color: 'var(--mark-good)' }];
  if (overnight) lines.unshift({ id: 'night', label: daily ? 'Night' : `Nights, average of the ${per}`, color: 'var(--ia-text)', dash: true });
  return <LineChart label={`Heart rate variability per ${daily ? 'night' : per}`} unit=" ms" table={table} band={{ label: 'Your normal range', color: BAND }} lines={lines}
    data={list.map((n) => ({ ...n, values: { night: n.hrv, week: n.hrvWeek }, band: pair(n.hrvLow, n.hrvHigh) }))} />;
}

const ms = (v) => `${number(v)} ms`, bpm = (v) => `${number(v)} bpm`;

export const Hrv = () => (
  <Nightly name="Heart rate variability" hint="The average of each night, under the day you woke up.">
    {({ from, to, nights, before, mean, has }) => {
      const latest = nights.findLast((n) => n.hrvStatus);
      return (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Tile label="Average" value={has('hrv') ? ms(mean('hrv')) : '–'}>{against(mean('hrv'), before.hrv, ' ms')}</Tile>
            <Tile label="Garmin’s verdict" value={latest ? words(latest.hrvStatus) : '–'}>{latest && `${dayMonth(latest.day)}${latest.hrvLow != null ? `. Normal is ${number(latest.hrvLow)} to ${number(latest.hrvHigh)} ms` : ''}`}</Tile>
            <Extremes rows={nights} of="hrv" name="night" show={ms} />
          </div>
          <HrvDetails {...{ from, to, nights }} />
        </>
      );
    }}
  </Nightly>
);

function HrvDetails({ from, to, nights }) {
  const [overnight, setOvernight] = useState(true), [shown, setShown] = useState(7);
  const rows = nights.filter((n) => n.hrv != null).reverse();
  return (
    <>
      <Section title="7-day averages" hint="Garmin compares the 7-day average with your normal range.">
        <HrvChart {...{ from, to, nights, overnight }} />
        <button type="button" aria-pressed={overnight} onClick={() => setOvernight(!overnight)}
          className={`mt-3 px-4 py-1.5 rounded-full border text-sm ${overnight ? 'bg-surface-raised border-text-muted' : 'border-border text-text-muted'}`}>Overnight averages</button>
      </Section>
      <Card className="divide-y divide-border">
        {rows.slice(0, shown).map((n) => (
          <div key={n.day} className="flex items-center gap-4 px-4 py-3 tabular-nums">
            <span className="flex-1"><span className="block font-medium">{shortWeekday(n.day)}</span><span className="text-sm text-text-muted">{dayMonth(n.day)}</span></span>
            <span className="w-32"><span className="flex items-center gap-2"><HrvMark status={n.hrvStatus} /> {n.hrvWeek == null ? '–' : ms(n.hrvWeek)}</span><span className="text-xs text-text-muted">7-day, {HRV[hrvKind(n.hrvStatus)].label.toLowerCase()}</span></span>
            <span className="w-20 text-right"><span className="block">{ms(n.hrv)}</span><span className="text-xs text-text-muted">Overnight</span></span>
          </div>
        ))}
      </Card>
      {rows.length > shown && <div className="text-center"><Button onClick={() => setShown(shown + 28)}>Show more</Button></div>}
    </>
  );
}

// One night in stages. Without a chosen night, the latest of the period.
function Night({ day }) {
  const { data, error } = useApi(`data/night/${day}`), night = data?.night?.day === day && data.night;
  return (
    <Section title={`Night to ${shortWeekday(day)} ${dayMonth(day)}`}>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="min-h-44">
        {night && <p className="my-2"><span className="text-2xl font-semibold">{number(night.score)}</span> <span className="text-sm text-text-muted">sleep score · {duration(night.asleep)} asleep</span></p>}
        {night?.stages ? <Hypnogram stages={night.stages} legend /> : data && <None>No sleep stages of this night.</None>}
      </div>
    </Section>
  );
}

export const Sleep = () => {
  const [chosen, choose] = useState(null);
  return (
  <Nightly name="Sleep" hint="Each night, under the day you woke up.">
    {({ nights, before, list, daily, each, averaged, select: zoomIn, mean, has }) => {
      const slept = nights.filter((n) => n.sleepSeconds > 0), night = slept.find((n) => n.day === chosen) ?? slept.at(-1);
      const select = daily ? (d) => d.sleepSeconds > 0 && choose(d.key) : zoomIn, pick = daily ? ' Select a night to see its stages.' : averaged;
      const asleep = mean('sleepSeconds'), minutes = asleep != null && before.sleepSeconds != null ? (asleep - before.sleepSeconds) / 60 : null;
      return (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Tile label="Sleep score, average" value={number(mean('sleepScore'))}>{against(mean('sleepScore'), before.sleepScore)}</Tile>
            <Tile label="Time asleep, average" value={duration(asleep)}>{against(minutes, minutes == null ? null : 0, ' min')}</Tile>
            <Extremes rows={nights} of="sleepScore" name="score" show={number} />
          </div>
          {night && <Night day={night.day} />}
          <Section title="Sleep score" hint={`Out of 100. Garmin calls 80 and up good.${pick}`}>
            {has('sleepScore') ? <ColumnChart label={`Sleep score per ${each}`} unit="" digits={0} groups={[[{ id: 'score', label: 'Sleep score', color: 'var(--chart-1)' }]]}
              data={list.map((n) => ({ ...n, values: { score: n.sleepScore } }))} onOpen={select}
              details={(d) => (d.sleepSeconds ? [{ label: 'asleep', value: duration(d.sleepSeconds) }] : [])} /> : <None>No sleep scores in this period, or not fetched yet.</None>}
          </Section>
          <Section title="Time asleep" hint={`Hours per ${each}.${pick}`}>
            {has('sleepSeconds') ? <ColumnChart label={`Hours asleep per ${each}`} unit=" h" groups={[[{ id: 'hours', label: 'Asleep', color: 'var(--chart-1)' }]]}
              data={list.map((n) => ({ ...n, values: { hours: n.sleepSeconds == null ? null : n.sleepSeconds / 3600 } }))} onOpen={select} /> : <None>No sleep in this period, or not fetched yet.</None>}
          </Section>
        </>
      );
    }}
  </Nightly>
  );
};

export const RestingHeartRate = () => (
  <Nightly name="Resting heart rate" hint="Lower than usual often means rested, higher can mean tired, stressed or ill.">
    {({ from, to, nights, before, mean }) => {
      const days = nights.filter((n) => n.restingHeartRate != null), last = days.at(-1), span = Math.max(daysBetween(from, to), 1);
      return (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Tile label="Latest" value={last ? bpm(last.restingHeartRate) : '–'}>{last && dayMonth(last.day)}</Tile>
            <Tile label="Average" value={last ? bpm(mean('restingHeartRate')) : '–'}>{against(mean('restingHeartRate'), before.restingHeartRate, ' bpm')}</Tile>
            <Extremes rows={days} of="restingHeartRate" name="day" show={bpm} />
          </div>
          <Section title="Resting heart rate" hint="Beats per minute per day, with the average of 7 days.">
            {days.length > 1 ? <TrendChart months={axis(from, to)} window={7} color="var(--chart-2)" unit=" bpm" label="Resting heart rate" lineLabel="Average of 7 days" pointLabel="Day"
              points={days.map((n) => ({ x: daysBetween(from, n.day) / span, value: n.restingHeartRate, title: `${dayMonth(n.day)} ${n.day.slice(0, 4)}` }))} />
              : <None>No measurements in this period, or not fetched yet.</None>}
          </Section>
        </>
      );
    }}
  </Nightly>
);
