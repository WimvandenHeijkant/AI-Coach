import { useState } from 'react';
import { useApi } from './api.js';
import { TrendChart } from './charts.jsx';
import { addDays, addMonths, dayMonth, daysBetween, monthName } from './dates.js';
import { number } from './format.js';
import { Choice, Section, Tile } from './tiles.jsx';

const RANGES = { '3 months': 91, '12 months': 365, All: null };
const average = (list, key) => {
  const values = list.map((w) => w[key]).filter((v) => v != null);
  return values.length ? values.reduce((n, v) => n + v, 0) / values.length : null;
};

// Hidden until there is a weigh-in.
export function Weight() {
  const { data } = useApi('data/weight', 60000);
  const [range, setRange] = useState('12 months');
  if (!data?.weighIns.length) return null;
  const { today, weighIns } = data, last = weighIns.at(-1);
  const from = RANGES[range] ? addDays(today, -RANGES[range]) : weighIns[0].day, span = Math.max(daysBetween(from, today), 1);
  const shown = weighIns.filter((w) => w.day >= from), at = (day) => daysBetween(from, day) / span;
  const between = (a, b) => weighIns.filter((w) => w.day > addDays(today, -a) && w.day <= addDays(today, -b));
  const now = average(between(7, 0), 'weightKg'), before = average(between(37, 30), 'weightKg'), change = now != null && before != null ? now - before : null;

  // At most 7 labels, on the first of a month; in long periods with the year.
  const step = Math.max(1, Math.ceil(span / 30.4 / 7)), labels = [];
  for (let m = addMonths(from, 1); m <= today; m = addMonths(m, step)) labels.push({ x: at(m), label: `${monthName(m, 'short')}${span > 400 ? ` ${m.slice(2, 4)}` : ''}` });
  const chart = (title, hint, key, props) => {
    const points = shown.filter((w) => w[key] != null).map((w) => ({ x: at(w.day), value: w[key], title: `${dayMonth(w.day)} ${w.day.slice(0, 4)}` }));
    return (
      <Section title={title} hint={hint}>
        {points.length > 1 ? <TrendChart points={points} months={labels} window={7} digits={1} label={title} pointLabel="Weigh-in" lineLabel="Average of 7 weigh-ins" {...props} />
          : <p className="text-sm text-text-muted">Not enough weigh-ins in this period.</p>}
      </Section>
    );
  };
  const has = (key) => weighIns.some((w) => w[key] != null);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto"><h2 className="text-xl font-bold">Weight</h2><p className="text-sm text-text-muted">From your Withings scale, the first weigh-in of each day.</p></div>
        <Choice label="Period for weight" options={Object.keys(RANGES)} value={range} onChange={setRange} />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Tile label="Latest weigh-in" value={`${number(last.weightKg, 1)} kg`}>{dayMonth(last.day)} {last.day.slice(0, 4)}</Tile>
        <Tile label="Average of 7 days" value={now == null ? '–' : `${number(now, 1)} kg`}>{change == null ? 'Nothing to compare with yet' : `${change > 0 ? '+' : ''}${number(change, 1)} kg against a month ago`}</Tile>
        {has('fatPercent') && <Tile label="Body fat" value={last.fatPercent == null ? '–' : `${number(last.fatPercent, 1)}%`}>Latest weigh-in. An estimate by the scale</Tile>}
        {has('muscleMassKg') && <Tile label="Muscle mass" value={last.muscleMassKg == null ? '–' : `${number(last.muscleMassKg, 1)} kg`}>Latest weigh-in. An estimate by the scale</Tile>}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        {chart('Weight', 'Kilograms. Look at the line: single days move with water and food.', 'weightKg', { color: 'var(--chart-1)', unit: ' kg' })}
        {has('fatPercent') && chart('Body fat', 'Percent of your weight, as the scale estimates it.', 'fatPercent', { color: 'var(--chart-2)', unit: '%' })}
      </div>
    </section>
  );
}
