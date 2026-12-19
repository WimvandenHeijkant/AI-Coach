// Steps, intensity minutes and Body Battery over time.
import { useApi } from './api.js';
import { ColumnChart, LineChart } from './charts.jsx';
import { dayMonth } from './dates.js';
import { number } from './format.js';
import { average, buckets, grainOf, perBucket } from './period.js';
import { SectionHeader, usePeriod } from './PeriodBar.jsx';
import { None, Section, Tile } from './tiles.jsx';
import { Notice } from './ui.jsx';

function Daily({ name, hint, title, has, values, tiles, children }) {
  const control = usePeriod('4w');
  const { data, error } = useApi(`data/daily?${control.query}&per=day`, 60000);
  const render = () => {
    const { from, to } = data, rows = data.rows.filter(has).reverse().map((r) => ({ ...r, ...values(r) })), per = grainOf(from, to);
    const list = perBucket(buckets(from, to, per), rows, Object.keys(rows[0] ? values(rows[0]) : {}));
    return (
      <>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{tiles(rows).map(([label, value, note]) => <Tile key={label} label={label} value={value}>{note}</Tile>)}</div>
        <Section title={title} hint={per === 'day' ? 'Per day.' : `Average per day, per ${per}.${children.length > 2 ? ` Select a ${per} to open it.` : ''}`}>
          {rows.length ? children(list, per, per === 'day' ? undefined : (d) => control.open(d.zoom)) : <None>Nothing measured in this period, or not fetched yet.</None>}
        </Section>
      </>
    );
  };
  return (
    <section className="space-y-4">
      <SectionHeader name={name} control={control} first={data?.firstDay} shown={data}>{hint}</SectionHeader>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && render()}
    </section>
  );
}
const best = (rows, key) => rows.reduce((a, r) => (!a || r[key] > a[key] ? r : a), null);
const common = (key, name) => (rows) => {
  const top = best(rows, key), last = rows.at(-1);
  return [['Latest', number(last?.[key]), last && dayMonth(last.day)], ['Average per day', number(average(rows, key)), `${rows.length} days`], [`Most ${name}`, number(top?.[key]), top && dayMonth(top.day)],
    ['Total', number(rows.reduce((n, r) => n + r[key], 0)), 'In this period']];
};

export const Steps = () => (
  <Daily name="Steps" hint="Everything your watch counted." title="Steps" has={(r) => r.steps != null} values={(r) => ({ steps: r.steps })} tiles={common('steps', 'in a day')}>
    {(list, per, open) => <ColumnChart label={`Steps per ${per}`} unit="" digits={0} groups={[[{ id: 'steps', label: 'Steps', color: 'var(--chart-1)' }]]} data={list.map((b) => ({ ...b, values: { steps: b.steps } }))} onOpen={open} />}
  </Daily>
);
export const Intensity = () => (
  <Daily name="Intensity minutes" hint="Garmin counts a vigorous minute twice." title="Intensity minutes" has={(r) => r.moderateMinutes != null || r.vigorousMinutes != null}
    values={(r) => ({ moderate: r.moderateMinutes ?? 0, vigorous: 2 * (r.vigorousMinutes ?? 0), minutes: (r.moderateMinutes ?? 0) + 2 * (r.vigorousMinutes ?? 0) })} tiles={common('minutes', 'in a day')}>
    {(list, per, open) => <ColumnChart label={`Intensity minutes per ${per}`} unit=" min" digits={0} groups={[[{ id: 'moderate', label: 'Moderate', color: 'var(--effort-low)' }, { id: 'vigorous', label: 'Vigorous, counted twice', color: 'var(--effort-high)' }]]}
      data={list.map((b) => ({ ...b, values: { moderate: b.moderate, vigorous: b.vigorous } }))} onOpen={open} />}
  </Daily>
);
export const Battery = () => (
  <Daily name="Body Battery" hint="Your energy from 0 to 100, as Garmin estimates it from heart rate, stress and sleep." title="Highest and lowest of the day" has={(r) => r.bodyBatteryHigh != null}
    values={(r) => ({ high: r.bodyBatteryHigh, low: r.bodyBatteryLow })}
    tiles={(rows) => { const last = rows.at(-1), top = best(rows, 'high'); return [['Latest high', number(last?.high), last && dayMonth(last.day)], ['Latest low', number(last?.low), last && dayMonth(last.day)], ['Average high', number(average(rows, 'high')), `${rows.length} days`], ['Best', number(top?.high), top && dayMonth(top.day)]]; }}>
    {(list, per) => <LineChart label={`Body Battery per ${per}`} zero data={list.map((b) => ({ ...b, values: { high: b.high, low: b.low } }))}
      lines={[{ id: 'high', label: 'Highest', color: 'var(--chart-1)', dots: list.length <= 31 }, { id: 'low', label: 'Lowest', color: 'var(--chart-2)', dots: list.length <= 31 }]} />}
  </Daily>
);
