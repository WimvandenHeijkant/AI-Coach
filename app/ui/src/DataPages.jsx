import { useEffect, useState } from 'react';
import { useApi } from './api.js';
import { day, duration, moment, number, weekday, words } from './format.js';
import { CountsAs } from './CountsAs.jsx';
import { Button, Modal, Notice, Pager, Table, inputStyle } from './ui.jsx';

const SIZE = 50;
const unit = (v, u, digits) => (v == null ? '–' : `${number(v, digits)} ${u}`);

export function ActivitiesPage() {
  const [text, setText] = useState('');
  const [query, setQuery] = useState({ search: '', type: '', offset: 0 });
  const [open, setOpen] = useState(null);
  useEffect(() => {   // search once typing pauses
    const timer = setTimeout(() => setQuery((q) => (q.search === text ? q : { ...q, search: text, offset: 0 })), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, error, reload } = useApi(`data/activities?${new URLSearchParams({ ...query, limit: SIZE })}`);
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
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {data && <Table rows={data.rows} rowKey={(r) => r.id} onOpen={setOpen}
        empty={query.search || query.type ? 'No activities match.' : 'No activities yet. They appear here once the Garmin sync has fetched them.'}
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
      {open && <RecordsDialog title={open.name ?? 'Activity'} source={open.source} id={open.id} onClose={() => setOpen(null)} />}
    </>
  );
}

export function DailyPage() {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(null);
  const { data, error } = useApi(`data/daily?limit=${SIZE}&offset=${offset}`);
  return (
    <>
      <h1 className="text-2xl font-bold mb-6">Daily values</h1>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {data && <Table rows={data.rows} rowKey={(r) => r.day} onOpen={setOpen}
        empty="No days yet. They appear here once the Garmin sync has fetched them."
        columns={[
          { label: 'Day', render: (r) => `${weekday(r.day)} ${day(r.day)}` },
          { label: 'Sleep', right: true, render: (r) => duration(r.sleepSeconds) },
          { label: 'Sleep score', right: true, render: (r) => number(r.sleepScore) },
          { label: 'HRV', right: true, render: (r) => unit(r.hrv, 'ms') },
          { label: 'Resting heart rate', right: true, render: (r) => unit(r.restingHeartRate, 'bpm') },
          { label: 'Body Battery', right: true, render: (r) => (r.bodyBatteryHigh == null ? '–' : `${number(r.bodyBatteryLow)}–${number(r.bodyBatteryHigh)}`) },
          { label: 'Stress', right: true, render: (r) => number(r.stress) },
          { label: 'Steps', right: true, render: (r) => number(r.steps) },
          { label: 'Moderate / vigorous', right: true, render: (r) => `${number(r.moderateMinutes)} / ${number(r.vigorousMinutes)} min` },
        ]} />}
      {data && <Pager offset={offset} size={SIZE} total={data.total} onChange={setOffset} />}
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
