import { useState } from 'react';
import { api, useApi } from './api.js';
import { ConnectDialog, ImportDialog, OAuthDialog, SettingsDialog, UrlDialog } from './CrawlerDialogs.jsx';
import { day, duration, moment, number, words } from './format.js';
import { Badge, Button, Card, Notice, Table } from './ui.jsx';

const RUN_STATUS = {
  running: ['info', 'Running'], completed: ['success', 'Completed'], stopped: ['neutral', 'Stopped'],
  rate_limited: ['warning', 'Paused by the source'], auth_required: ['danger', 'Sign-in needed'],
  failed: ['danger', 'Failed'], interrupted: ['neutral', 'Interrupted'],
};
const RunBadge = ({ status }) => <Badge tone={RUN_STATUS[status][0]}>{RUN_STATUS[status][1]}</Badge>;

const CONNECTION = {
  connected: ['success', 'Connected'], expired: ['danger', 'Sign-in needed'], disconnected: ['neutral', 'Not connected'],
};

const PHASE = {
  recent_days: () => 'Fetching the last 7 days',
  last_year: (s) => `Fetching a year of sleep and recovery${s.position ? `: ${day(s.position)}` : ''}`,
  recent_ranges: () => 'Fetching recent trends and planning',
  snapshots: () => 'Fetching profile, records and devices',
  activities: (s) => `Fetching activities${s.activitiesChecked ? `: ${number(s.activitiesChecked)} checked` : ''}`,
  ranges: (s) => `Looking for the start of your history${s.position ? `: ${day(s.position)}` : ''}`,
  measurements: () => 'Fetching measurements',
  account: () => 'Fetching devices and goals',
  older_days: (s) => `Working back through your history${s.position ? `: ${day(s.position)}` : ''}`,
};

export default function CrawlersPage() {
  const { data, error, reload } = useApi('crawlers', 4000);
  return (
    <>
      <h1 className="text-2xl font-bold mb-6">Crawlers</h1>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {data?.length === 0 && <Notice>No crawler has registered yet. This takes a few seconds after starting.</Notice>}
      <div className="space-y-12">{data?.map((c) => <Crawler key={c.source} crawler={c} reload={reload} />)}</div>
    </>
  );
}

function Crawler({ crawler, reload }) {
  const { source, name, connection, config, lastRun, online } = crawler;
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState(null);
  const running = lastRun?.status === 'running';
  const details = useApi(`crawlers/${source}/details`, running ? 5000 : 15000);
  const act = async (path) => {
    setError(null);
    try { await api(`crawlers/${source}/${path}`, { method: 'POST' }); } catch (e) { setError(e.message); }
    reload();
  };
  const disconnect = () => {
    if (window.confirm(`Disconnect ${name}? Syncing stops. Data that was already fetched is kept.`)) act('disconnect');
  };
  const close = () => setDialog(null);
  const connected = connection !== 'disconnected', oauth = crawler.manifest.login?.type === 'oauth', byUrl = crawler.manifest.login?.type === 'url';
  const Connect = oauth ? OAuthDialog : byUrl ? UrlDialog : ConnectDialog;

  return (
    <section className="space-y-6">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold flex items-center gap-2">{name} <Badge tone={CONNECTION[connection][0]}>{CONNECTION[connection][1]}</Badge></h2>
            <p className="text-xs text-text-muted mt-1">
              {crawler.accountName && `${crawler.accountName} · `}
              {config.scheduled ? `Every ${config.intervalHours === 1 ? 'hour' : `${config.intervalHours} hours`}` : 'Only when you start it'}
              {connected && !running && config.scheduled && crawler.nextRunAt && ` · Next sync ${moment(crawler.nextRunAt)}`}
              {crawler.lastQuick && ` · Quick look ${moment(crawler.lastQuick.startedAt)}${crawler.lastQuick.status === 'running' ? ', now' : ''}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {connection !== 'connected' && <Button variant="primary" onClick={() => setDialog('connect')} disabled={running}>{connected ? 'Sign in again' : 'Connect'}</Button>}
            {running
              ? <Button variant="danger" onClick={() => act('stop')} disabled={lastRun.stopRequested}>{lastRun.stopRequested ? 'Stopping…' : 'Stop'}</Button>
              : connected && <Button onClick={() => act('run')} disabled={crawler.runRequested}>{crawler.runRequested ? 'Starting…' : 'Run now'}</Button>}
            {crawler.manifest.import && <Button onClick={() => setDialog('import')}>{crawler.manifest.import.label}</Button>}
            <Button onClick={() => setDialog('settings')}>Settings</Button>
            {connected && <Button variant="danger" onClick={disconnect} disabled={running}>Disconnect</Button>}
          </div>
        </div>
        {error && <Notice tone="danger" className="mt-4">{error}</Notice>}
        {(oauth || byUrl) && ['requested', 'checking'].includes(crawler.login?.state) && <Notice className="mt-4">Connecting…</Notice>}
        {(oauth || byUrl) && crawler.login?.state === 'failed' && <Notice tone="danger" className="mt-4">{crawler.login.message}</Notice>}
        {!online && <Notice tone="warning" className="mt-4">The worker is not responding. Check the {source}-worker container.</Notice>}
        {!running && lastRun?.message && <Notice tone={RUN_STATUS[lastRun.status][0] === 'warning' ? 'warning' : 'danger'} className="mt-4">{lastRun.message}</Notice>}
        {running && <Progress run={lastRun} />}
      </Card>

      {details.error && <Notice tone="danger">{details.error}</Notice>}
      {details.data && <Coverage crawler={crawler} details={details.data} />}
      {details.data && <Runs runs={details.data.runs} />}
      {dialog === 'connect' && <Connect crawler={crawler} reload={reload} onClose={close} />}
      {dialog === 'import' && <ImportDialog crawler={crawler} reload={() => { reload(); details.reload?.(); }} onClose={close} />}
      {dialog === 'settings' && <SettingsDialog crawler={crawler} reload={reload} onClose={close} />}
    </section>
  );
}

function Progress({ run }) {
  const { stats, phase } = run;
  const percent = phase === 'older_days' ? stats.percent : null;
  return (
    <div className="mt-4 p-4 bg-info/10 border border-info/30 rounded-lg text-info text-sm">
      <div className="flex justify-between gap-4 font-semibold">
        <span>{PHASE[phase]?.(stats) ?? 'Starting'}</span>{percent != null && <span>{percent}%</span>}
      </div>
      {percent != null && (
        <div className="w-full bg-info/20 rounded-full h-2.5 mt-2">
          <div className="bg-primary h-2.5 rounded-full transition-all duration-500" style={{ width: `${Math.max(percent, 2)}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs">{number(stats.stored)} records{stats.files > 0 && ` and ${number(stats.files)} recordings`} fetched in this run. Last update {moment(run.updatedAt)}.</p>
    </div>
  );
}

function Coverage({ crawler, details }) {
  const kinds = Object.fromEntries(details.kinds.map((k) => [k.kind, k]));
  const off = new Set(crawler.config.disabledGroups);
  const rows = crawler.manifest.groups.map((g) => {
    const found = g.kinds.map((k) => kinds[k]).filter(Boolean);
    const dates = (key) => found.map((k) => k[key]).filter(Boolean).sort();
    return {
      ...g, off: off.has(g.id) || off.has(g.needs), ok: found.reduce((n, k) => n + k.ok, 0),
      failed: found.filter((k) => k.error > 0), first: dates('firstDay')[0], last: dates('lastDay').at(-1),
    };
  });
  return (
    <div>
      <h3 className="text-lg font-semibold mb-3">What is stored <span className="text-sm font-normal text-text-muted">{details.databaseSize} in the database</span></h3>
      <Table rows={rows} rowKey={(r) => r.id} columns={[
        { label: 'Data', render: (r) => <><span className="font-medium">{r.label}</span> {r.off && <Badge>Off</Badge>}</> },
        { label: 'Records', right: true, render: (r) => number(r.ok) },
        { label: 'From', right: true, render: (r) => day(r.first) },
        { label: 'Until', right: true, render: (r) => day(r.last) },
        { label: 'Problems', render: (r) => (r.failed.length === 0 ? <span className="text-text-muted">None</span> : (
          <span className="text-xs text-warning">{r.failed.map((k) => `${words(k.kind)}: ${number(k.error)} failed (${k.exampleError})`).join(', ')}</span>
        )) },
      ]} />
    </div>
  );
}

const Runs = ({ runs }) => (
  <div>
    <h3 className="text-lg font-semibold mb-3">Recent syncs</h3>
    <Table rows={runs} rowKey={(r) => r.id} empty="No sync has run yet." columns={[
      { label: 'Started', render: (r) => <span className="whitespace-nowrap">{moment(r.startedAt)}</span> },
      { label: 'Status', render: (r) => <RunBadge status={r.status} /> },
      { label: 'Duration', right: true, render: (r) => duration((new Date(r.finishedAt ?? r.updatedAt) - new Date(r.startedAt)) / 1000) },
      { label: 'Records', right: true, render: (r) => number(r.stats.stored) },
      ...(runs.some((r) => r.stats.files > 0) ? [{ label: 'Recordings', right: true, render: (r) => number(r.stats.files) }] : []),
      { label: 'Failed', right: true, render: (r) => number(r.stats.errors) },
    ]} />
  </div>
);
