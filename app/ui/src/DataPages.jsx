import { useEffect, useState } from 'react';
import ActivityPage from './ActivityPage.jsx';
import { useApi } from './api.js';
import { day, duration, moment, number, weekday, words } from './format.js';
import { CountsAs } from './CountsAs.jsx';
import { buckets, grainOf } from './period.js';
import { PeriodBar, usePeriod } from './PeriodBar.jsx';
import { Tile } from './tiles.jsx';
import { Button, Modal, Notice, Pager, Table, inputStyle } from './ui.jsx';

const SIZE = 50;
const unit = (v, u, digits) => (v == null ? '–' : `${number(v, digits)} ${u}`);

export const activityLink = (a) => `#activities/${a.source ?? 'garmin'}/${encodeURIComponent(a.id)}`;
export const openActivity = (a) => { window.location.hash = activityLink(a); };

export function ActivitiesPage({ path: [source, id] }) {
  return id ? <ActivityPage key={id} source={source} id={decodeURIComponent(id)} /> : <Activities />;
}

function Activities() {
  const [text, setText] = useState('');
  const [query, setQuery] = useState({ search: '', type: '', offset: 0 });
  useEffect(() => {   // search once typing pauses
    const timer = setTimeout(() => setQuery((q) => (q.search === text ? q : { ...q, search: text, offset: 0 })), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const control = usePeriod('all');
  useEffect(() => { setQuery((q) => ({ ...q, offset: 0 })); }, [control.query]);
  const { data, error, reload } = useApi(`data/activities?${new URLSearchParams({ ...query, limit: SIZE })}&${control.query}`);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold">Activities</h1>
        <div className="flex gap-2">
          <input className={inputStyle} type="search" placeholder="Search by name" aria-label="Search by name" value={text} onChange={(e) => setText(e.target.value)} />
          <select className={inputStyle} aria-label="Type" value={query.type} onChange={(e) => setQuery({ ...query, type: e.target.value, offset: 0 })}>
            <option value="">All types</option>
            {data?.types.map((t) => <option key={t.type} value={t.type}>{words(t.type)} ({t.n})</option>)}
          </select>
        </div>
      </div>
      <div className="mb-4"><PeriodBar control={control} label="activities" first={data?.firstDay} shown={data} /></div>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-4">
          <Tile label="Activities" value={number(data.total)} /><Tile label="Duration" value={duration(data.sums.seconds)} />
          <Tile label="Distance" value={unit(data.sums.km, 'km')} /><Tile label="Climb" value={unit(data.sums.climb, 'm')} /><Tile label="Load" value={number(data.sums.load)} />
        </div>
      )}
      {data && <Table rows={data.rows} rowKey={(r) => r.id} onOpen={openActivity}
        empty={query.search || query.type || data.firstDay ? 'No activities match.' : 'No activities yet. They appear here once the Garmin sync has fetched them.'}
        columns={[
          { label: 'Date', render: (r) => day(r.day) },
          { label: 'Name', render: (r) => r.name ?? '–' },
          { label: 'Type', render: (r) => <span className="whitespace-nowrap">{words(r.type)}</span> },
          { label: 'Counts as', render: (r) => <CountsAs activity={r} onChanged={reload} /> },
          { label: 'Duration', right: true, render: (r) => duration(r.durationSeconds) },
          { label: 'Distance', right: true, render: (r) => (Number(r.distanceKm) ? unit(r.distanceKm, 'km', 1) : '–') },
          { label: 'Climb', right: true, render: (r) => unit(r.elevationGain, 'm') },
          { label: 'Heart rate', right: true, render: (r) => unit(r.averageHeartRate, 'bpm') },
          { label: 'Power', right: true, render: (r) => unit(r.averagePower, 'W') },
          { label: 'Load', right: true, render: (r) => number(r.trainingLoad) },
        ]} />}
      {data && <Pager {...query} size={SIZE} total={data.total} onChange={(offset) => setQuery({ ...query, offset })} />}
    </>
  );
}

export function DailyPage() {
  const [open, setOpen] = useState(null);
  const control = usePeriod('4w');
  const { data: found, error } = useApi(`data/daily?${control.query}&per=${control.period.length === 'all' || ['1y', '3y'].includes(control.period.length) ? 'month' : grainOf(control.from, control.to)}`);
  const titles = found && new Map(buckets(found.from, found.to, found.per).map((b) => [b.key, b]));
  const a = found?.average, daily = found?.per === 'day';
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold">Daily values</h1>
        <PeriodBar control={control} label="daily values" first={found?.firstDay} shown={found} />
      </div>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {a?.days > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4 mb-4">
          <Tile label="Sleep" value={duration(a.sleepSeconds)}>Average of {number(a.days)} days</Tile><Tile label="Sleep score" value={number(a.sleepScore)}>Average</Tile>
          <Tile label="HRV" value={unit(a.hrv, 'ms')}>Average</Tile><Tile label="Resting heart rate" value={unit(a.restingHeartRate, 'bpm')}>Average</Tile>
          <Tile label="Stress" value={number(a.stress)}>Average</Tile><Tile label="Steps" value={number(a.steps)}>Average per day</Tile>
        </div>
      )}
      {found && !daily && <p className="text-sm text-text-muted mb-2">Averages per {found.per}. Select one to open it.</p>}
      {found && <Table rows={found.rows} rowKey={(r) => r.day} onOpen={(r) => (daily ? setOpen(r) : control.open(titles.get(r.day).zoom))}
        empty="No days in this period, or not fetched yet."
        columns={[
          { label: words(found.per), render: (r) => (daily ? `${weekday(r.day)} ${day(r.day)}` : titles.get(r.day)?.title ?? day(r.day)) },
          { label: 'Sleep', right: true, render: (r) => duration(r.sleepSeconds) },
          { label: 'Sleep score', right: true, render: (r) => number(r.sleepScore) },
          { label: 'HRV', right: true, render: (r) => unit(r.hrv, 'ms') },
          { label: 'Resting heart rate', right: true, render: (r) => unit(r.restingHeartRate, 'bpm') },
          { label: 'Body Battery', right: true, render: (r) => (r.bodyBatteryHigh == null ? '–' : `${number(r.bodyBatteryLow)}–${number(r.bodyBatteryHigh)}`) },
          { label: 'Stress', right: true, render: (r) => number(r.stress) },
          { label: 'Steps', right: true, render: (r) => number(r.steps) },
          { label: 'Moderate / vigorous', right: true, render: (r) => `${number(r.moderateMinutes)} / ${number(r.vigorousMinutes)} min` },
        ]} />}
      {open && <RecordsDialog title={day(open.day)} source={open.source} id={open.day} onClose={() => setOpen(null)} />}
    </>
  );
}

// Everything stored about one activity or day, exactly as Garmin sent it.
export function RecordsDialog({ title, source, id, onClose }) {
  const { data, error } = useApi(`data/records/${source}/${encodeURIComponent(id)}`);
  const [selected, setSelected] = useState(null);
  const record = data?.find((r) => r.kind === selected) ?? data?.[0];
  const file = data?.find((r) => r.kind === 'activity_file');
  return (
    <Modal title={title} onClose={onClose} wide>
      {error && <Notice tone="danger">{error}</Notice>}
      {data?.length === 0 && <p className="text-sm text-text-muted">Nothing stored.</p>}
      {record && (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <select className={`${inputStyle} sm:w-72`} aria-label="Record" value={record.kind} onChange={(e) => setSelected(e.target.value)}>
              {data.map((r) => <option key={r.kind} value={r.kind}>{words(r.kind)}</option>)}
            </select>
            {file && <a className="text-sm text-primary dark:text-info hover:underline" href={`api/data/files/${source}/${encodeURIComponent(id)}`}>Download original recording</a>}
            <span className="text-xs text-text-muted sm:ml-auto">Fetched {moment(record.fetchedAt)}</span>
          </div>
          <pre className="text-xs bg-canvas border border-border rounded p-3 overflow-auto max-h-[55vh]">{JSON.stringify(record.payload, null, 2)}</pre>
        </>
      )}
      <div className="flex justify-end mt-4"><Button onClick={onClose}>Close</Button></div>
    </Modal>
  );
}
