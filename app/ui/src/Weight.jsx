import { useApi } from './api.js';
import { TrendChart } from './charts.jsx';
import { addDays, dayMonth, daysBetween } from './dates.js';
import { number } from './format.js';
import { average, axis, EVER } from './period.js';
import { SectionHeader, usePeriod } from './PeriodBar.jsx';
import { None, Section, Tile } from './tiles.jsx';
import { Notice } from './ui.jsx';

const date = (day) => `${dayMonth(day)} ${day.slice(0, 4)}`;

export function Weight() {
  const { data, error } = useApi('data/weight', 60000);
  const control = usePeriod('1y');
  if (error && !data) return <Notice tone="danger">{error}</Notice>;
  if (!data) return null;
  if (!data.weighIns.length) return <None>No weigh-ins yet. Connect Withings under Crawlers to see your weight here.</None>;
  const { weighIns } = data, first = weighIns[0].day, to = control.to, from = control.from === EVER ? first : control.from;
  const shown = weighIns.filter((w) => w.day >= from && w.day <= to), last = shown.at(-1), span = Math.max(daysBetween(from, to), 1), months = axis(from, to);
  // The first and the last week with weigh-ins in this period: single days say little.
  const end = last && average(shown.filter((w) => w.day > addDays(last.day, -7)), 'weightKg'), start = last && average(shown.filter((w) => w.day < addDays(shown[0].day, 7)), 'weightKg');
  const change = last && daysBetween(shown[0].day, last.day) >= 13 ? end - start : null;
  const chart = (title, hint, key, props) => {
    const points = shown.filter((w) => w[key] != null).map((w) => ({ x: daysBetween(from, w.day) / span, value: w[key], title: date(w.day) }));
    return (
      <Section title={title} hint={hint}>
        {points.length > 1 ? <TrendChart points={points} months={months} window={7} digits={1} label={title} pointLabel="Weigh-in" lineLabel="Average of 7 weigh-ins" {...props} />
          : <None>Not enough weigh-ins in this period.</None>}
      </Section>
    );
  };
  const has = (key) => weighIns.some((w) => w[key] != null), estimate = last && `${dayMonth(last.day)}. An estimate by the scale`;
  return (
    <section className="space-y-4">
      <SectionHeader name="Weight" control={control} first={first} shown={{ from, to }}>From your Withings scale, the first weigh-in of each day.</SectionHeader>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Tile label="Last weigh-in" value={last ? `${number(last.weightKg, 1)} kg` : '–'}>{last ? date(last.day) : 'None in this period'}</Tile>
        <Tile label="Average of the last 7 days" value={last ? `${number(end, 1)} kg` : '–'}>{change != null && `${change > 0 ? '+' : ''}${number(change, 1)} kg since ${date(shown[0].day)}`}</Tile>
        {has('fatPercent') && <Tile label="Body fat" value={last?.fatPercent == null ? '–' : `${number(last.fatPercent, 1)}%`}>{estimate}</Tile>}
        {has('muscleMassKg') && <Tile label="Muscle mass" value={last?.muscleMassKg == null ? '–' : `${number(last.muscleMassKg, 1)} kg`}>{estimate}</Tile>}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        {chart('Weight', 'Kilograms. Look at the line: single days move with water and food.', 'weightKg', { color: 'var(--chart-1)', unit: ' kg' })}
        {has('fatPercent') && chart('Body fat', 'Percent of your weight, as the scale estimates it.', 'fatPercent', { color: 'var(--chart-2)', unit: '%' })}
      </div>
    </section>
  );
}
