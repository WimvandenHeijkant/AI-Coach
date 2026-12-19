import { useApi } from './api.js';
import { ColumnChart, TrendChart } from './charts.jsx';
import { dayMonth, daysBetween } from './dates.js';
import { number } from './format.js';
import { average, axis, buckets, grainOf, perBucket, spanOf } from './period.js';
import { SectionHeader, usePeriod } from './PeriodBar.jsx';
import { against, None, Section, Tile } from './tiles.jsx';
import { Notice } from './ui.jsx';

export function Running() {
  const control = usePeriod('1y');
  const { data, error } = useApi(`data/trends?${control.query}`, 60000);
  return (
    <section className="space-y-4">
      <SectionHeader name="Running" control={control} first={data?.firstDay} shown={data}>
        A run counts as easy when at least 75% of it is below heart rate zone 3.
        {data?.syncedFrom > data?.from && ` Activities are in from ${dayMonth(data.syncedFrom)} ${data.syncedFrom.slice(0, 4)}; older ones are still being fetched.`}
      </SectionHeader>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <Charts {...data} open={control.open} />}
    </section>
  );
}

const km = (runs) => runs.reduce((n, r) => n + r.km, 0);

function Charts({ from, to, runs, runsBefore, decoupling, open }) {
  const per = grainOf(from, to), easy = runs.filter((r) => r.easy), easyBefore = (runsBefore ?? []).filter((r) => r.easy);
  const span = Math.max(daysBetween(from, to), 1), weeks = spanOf(from, to) / 7, months = axis(from, to);
  const longest = runs.reduce((best, r) => (r.km > (best?.km ?? 0) ? r : best), null);
  const efficiency = average(easy, 'efficiency'), cadence = average(easy, 'cadence');
  const list = perBucket(buckets(from, to, per), runs, []).map((b) => ({ ...b, values: { km: km(b.rows), longest: Math.max(0, ...b.rows.map((r) => r.km)) } }));
  const chart = (title, hint, key, props) => {
    const points = easy.filter((r) => r[key] != null).map((r) => ({ x: daysBetween(from, r.day) / span, value: r[key], title: `${dayMonth(r.day)} ${r.day.slice(0, 4)} · ${r.name}` }));
    return <Section title={title} hint={hint}>{points.length > 1 ? <TrendChart points={points} months={months} label={title} {...props} /> : <None>Not enough easy runs in this period.</None>}</Section>;
  };
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Tile label="Distance" value={`${number(km(runs), 1)} km`}>{runs.length} {runs.length === 1 ? 'run' : 'runs'}{weeks > 1.5 && `, ${number(km(runs) / weeks, 1)} km a week`}{runsBefore && `. ${against(km(runs), km(runsBefore), ' km')}`}</Tile>
        <Tile label="Longest run" value={longest ? `${number(longest.km, 1)} km` : '–'}>{longest ? `${dayMonth(longest.day)} ${longest.day.slice(0, 4)}` : 'No runs in this period'}</Tile>
        <Tile label="Efficiency" value={number(efficiency, 2)}>{against(efficiency, average(easyBefore, 'efficiency'), '', 2) ?? 'Average of easy runs'}</Tile>
        <Tile label="Cadence" value={cadence == null ? '–' : `${number(cadence)} spm`}>{against(cadence, average(easyBefore, 'cadence'), ' spm') ?? 'Average of easy runs'}</Tile>
        <Tile label="Decoupling" value={decoupling ? `${decoupling.value > 0 ? '+' : ''}${number(decoupling.value, 1)}%` : '–'}>{decoupling ? `${dayMonth(decoupling.day)}, ${number(decoupling.km, 1)} km. Under 5% is good` : 'Needs a steady, easy run of 45 minutes'}</Tile>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Section title={`Distance per ${per}`} hint={`Kilometres per ${per} and your longest run.${per === 'day' ? '' : ` Select a ${per} to open it.`}`}>
          <ColumnChart data={list} groups={[[{ id: 'km', label: 'Distance', color: 'var(--chart-1)' }]]} dot={per === 'day' ? undefined : { id: 'longest', label: 'Longest run', color: 'var(--chart-2)' }}
            unit=" km" label={`Running distance per ${per}`} onOpen={per === 'day' ? undefined : (d) => open(d.zoom)} />
        </Section>
        {chart('Aerobic efficiency', 'Metres per heartbeat on easy runs, corrected for hills where Garmin does so. Higher is fitter.', 'efficiency', { color: 'var(--chart-1)', digits: 2 })}
        {chart('Cadence', 'Steps per minute on easy runs.', 'cadence', { color: 'var(--chart-3)' })}
        {chart('Ground contact time', 'Milliseconds per step on easy runs. Shorter is usually more economical.', 'groundContact', { color: 'var(--chart-1)', unit: ' ms' })}
      </div>
    </>
  );
}
