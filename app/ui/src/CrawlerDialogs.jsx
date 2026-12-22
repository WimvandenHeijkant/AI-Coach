import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Code } from './Auth.jsx';
import { Badge, Button, Field, Modal, Notice, inputStyle } from './ui.jsx';

// E-mail and password, then a code if Garmin asks for one.
export function ConnectDialog({ crawler, reload, onClose }) {
  const { source, login, connection } = crawler;
  const [form, setForm] = useState({ email: '', password: '', code: '' });
  const [started, setStarted] = useState(false);
  const [error, setError] = useState(null);
  const state = started ? login?.state : null;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  useEffect(() => {   // follow the sign-in closely while it runs
    if (!started) return undefined;
    const timer = setInterval(reload, 1500);
    return () => clearInterval(timer);
  }, [started, reload]);

  const finished = started && !login && connection === 'connected';
  useEffect(() => { if (finished) onClose(); }, [finished, onClose]);

  const send = async (path, body) => {
    setError(null);
    try {
      await api(`crawlers/${source}/${path}`, { method: 'POST', body });
      await reload();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };
  const signIn = async (e) => {
    e.preventDefault();
    if (await send('login', { email: form.email, password: form.password })) {
      setForm({ ...form, password: '', code: '' });
      setStarted(true);
    }
  };
  const sendCode = async (e) => {
    e.preventDefault();
    if (await send('login/code', { code: form.code })) setForm({ ...form, code: '' });
  };
  const cancel = () => {
    if (started) api(`crawlers/${source}/login`, { method: 'DELETE' }).then(reload, () => {});
    onClose();
  };

  const asksCode = state === 'code_required';
  const busy = state === 'requested' || state === 'checking';
  const problem = error || (state === 'failed' && login.message);
  return (
    <Modal title={`Connect ${crawler.name}`} onClose={cancel}>
      {problem && <Notice tone="danger" className="mb-4">{problem}</Notice>}
      {asksCode ? (
        <form onSubmit={sendCode} className="space-y-4">
          <Field label="Code" hint="Garmin sent you a code by e-mail or text message.">
            <input className={inputStyle} value={form.code} onChange={set('code')} autoFocus required autoComplete="one-time-code" inputMode="numeric" />
          </Field>
          <Buttons><Button onClick={cancel}>Cancel</Button><Button type="submit" variant="primary">Continue</Button></Buttons>
        </form>
      ) : (
        <form onSubmit={signIn} className="space-y-4">
          <Field label="E-mail"><input className={inputStyle} type="email" value={form.email} onChange={set('email')} required autoComplete="off" disabled={busy} /></Field>
          <Field label="Password" hint="Used once to sign in to Garmin. Only the session Garmin returns is kept.">
            <input className={inputStyle} type="password" value={form.password} onChange={set('password')} required={!busy} autoComplete="off" disabled={busy} />
          </Field>
          <Buttons>
            <Button onClick={cancel}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Signing in…' : 'Connect'}</Button>
          </Buttons>
        </form>
      )}
    </Modal>
  );
}

// A source that gives a secret address, such as a calendar feed. The worker checks and keeps it; it is not stored here.
export function UrlDialog({ crawler, reload, onClose }) {
  const { source, login, connection, manifest } = crawler;
  const [url, setUrl] = useState('');
  const [started, setStarted] = useState(false);
  const [error, setError] = useState(null);
  const state = started ? login?.state : null;
  useEffect(() => {
    if (!started) return undefined;
    const timer = setInterval(reload, 1500);
    return () => clearInterval(timer);
  }, [started, reload]);
  const finished = started && !login && connection === 'connected';
  useEffect(() => { if (finished) onClose(); }, [finished, onClose]);
  const send = async (e) => {
    e.preventDefault();
    setError(null);
    try { await api(`crawlers/${source}/login`, { method: 'POST', body: { url } }); setUrl(''); setStarted(true); await reload(); } catch (err) { setError(err.message); }
  };
  const cancel = () => { if (started) api(`crawlers/${source}/login`, { method: 'DELETE' }).then(reload, () => {}); onClose(); };
  const busy = state === 'requested' || state === 'checking', problem = error || (state === 'failed' && login.message);
  return (
    <Modal title={`Connect ${crawler.name}`} onClose={cancel}>
      {problem && <Notice tone="danger" className="mb-4">{problem}</Notice>}
      <form onSubmit={send} className="space-y-4">
        <Field label={manifest.login.label ?? 'Address'} hint={manifest.login.hint}>
          <input className={inputStyle} type="password" value={url} onChange={(e) => setUrl(e.target.value)} required={!busy} autoComplete="off" disabled={busy} placeholder="webcal://…" />
        </Field>
        <Buttons><Button onClick={cancel}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</Button></Buttons>
      </form>
    </Modal>
  );
}

// Files exported from the source, such as the history of TrainingPeaks. Read here, sent one at a time.
export function ImportDialog({ crawler, reload, onClose }) {
  const { source, manifest } = crawler;
  const [files, setFiles] = useState([]), [done, setDone] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const [picker, setPicker] = useState(0);   // a new file input after each import, so the same files can be chosen again
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone([]);
    for (const file of files) {
      try {
        const r = await api(`crawlers/${source}/import`, { method: 'POST', body: { csv: await file.text() } });
        setDone((d) => [...d, { name: file.name, ...r }]);
      } catch (err) { setError(`${file.name}: ${err.message}`); break; }
    }
    setBusy(false);
    setFiles([]);
    setPicker((n) => n + 1);
    reload();
  };
  return (
    <Modal title={manifest.import.label} onClose={onClose}>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      <form onSubmit={send} className="space-y-4">
        <Field label="Files" hint={manifest.import.hint}>
          <input key={picker} className={inputStyle} type="file" accept={manifest.import.accept} multiple disabled={busy} onChange={(e) => { setFiles([...e.target.files]); setDone([]); }} />
        </Field>
        {done.length > 0 && (
          <Notice tone="success">
            <p className="font-medium">Imported. Choose more files, or close.</p>
            <ul className="mt-1 space-y-1">{done.map((d) => (
              <li key={d.name}>{d.name}: {d.rows} workouts{d.from && ` from ${d.from} to ${d.to}`}, {d.planned} planned, {d.comments} with a description or comments.</li>
            ))}</ul>
          </Notice>
        )}
        <Buttons><Button onClick={onClose}>{done.length ? 'Close' : 'Cancel'}</Button>
          <Button type="submit" variant="primary" disabled={busy || !files.length}>{busy ? 'Importing…' : 'Import'}</Button></Buttons>
      </form>
    </Modal>
  );
}

// A source with its own sign-in page. It needs an app of your own there, once.
export function OAuthDialog({ crawler, reload, onClose }) {
  const { source, name, manifest, appPending } = crawler;
  const ready = Boolean(manifest.login.clientId);
  const [editing, setEditing] = useState(!ready);
  const [app, setApp] = useState({ clientId: '', clientSecret: '' });
  const [sent, setSent] = useState(null);   // when the app went to the worker
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const here = new URL('.', window.location.href).href.split(/[?#]/)[0];
  const go = async () => {
    setBusy(true);
    setError(null);
    try { window.location.assign((await api(`crawlers/${source}/login/start`, { method: 'POST' })).url); } catch (e) { setError(e.message); setBusy(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`crawlers/${source}/app`, { method: 'PUT', body: app });
      await reload();
      setApp({ clientId: '', clientSecret: '' });
      setSent(Date.now());
    } catch (err) { setError(err.message); setBusy(false); }
  };
  useEffect(() => {   // the worker picks it up within a few seconds
    if (!sent) return undefined;
    if (!appPending) { setSent(null); setEditing(false); go(); return undefined; }
    const timer = setInterval(() => {
      if (Date.now() - sent < 30_000) { reload(); return; }
      setSent(null);
      setBusy(false);
      setError(`The ${source}-worker container does not respond. Check if it runs, then try again.`);
    }, 1000);
    return () => clearInterval(timer);
  }, [sent, appPending]);   // go and reload only matter at that moment

  return (
    <Modal title={`Connect ${name}`} onClose={onClose}>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {editing ? (
        <form onSubmit={save} className="space-y-4">
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>Open the <a className="text-primary dark:text-info hover:underline" href="https://developer.withings.com/dashboard/" target="_blank" rel="noreferrer">Withings developer dashboard</a>, sign in and create an application for the <b>Public API</b>.</li>
            <li>Use this callback URL:<br /><Code>{`${here}api/crawlers/${source}/callback`}</Code></li>
            <li>Enter the client ID and secret you get there:</li>
          </ol>
          <Field label="Client ID"><input className={inputStyle} value={app.clientId} onChange={(e) => setApp({ ...app, clientId: e.target.value })} required autoComplete="off" spellCheck="false" disabled={busy} /></Field>
          <Field label="Client secret" hint="Kept by the crawler only. It is not stored in the database and not shown again.">
            <input className={inputStyle} type="password" value={app.clientSecret} onChange={(e) => setApp({ ...app, clientSecret: e.target.value })} required={!busy} autoComplete="new-password" disabled={busy} />
          </Field>
          <Buttons><Button onClick={ready ? () => setEditing(false) : onClose} disabled={busy}>{ready ? 'Back' : 'Cancel'}</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : `Save and continue to ${name}`}</Button></Buttons>
        </form>
      ) : (
        <>
          <p className="text-sm">You sign in at {name} and choose there what AI Coach may read. Your password does not come here.</p>
          <p className="text-sm text-text-muted mt-3">Client ID <Code>{manifest.login.clientId}</Code> · <button type="button" className="text-primary dark:text-info hover:underline" onClick={() => setEditing(true)}>Change ID or secret</button></p>
          <Buttons><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={go} disabled={busy}>Continue to {name}</Button></Buttons>
        </>
      )}
    </Modal>
  );
}

const INTERVALS = [1, 3, 6, 12, 24];

export function SettingsDialog({ crawler, reload, onClose }) {
  const [config, setConfig] = useState(crawler.config);
  const [error, setError] = useState(null);
  const off = new Set(config.disabledGroups);
  const toggle = (id) => {
    const next = new Set(off);
    if (!next.delete(id)) next.add(id);
    setConfig({ ...config, disabledGroups: [...next] });
  };
  const save = async (e) => {
    e.preventDefault();
    try {
      await api(`crawlers/${crawler.source}/config`, { method: 'PUT', body: config });
      await reload();
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <Modal title={`${crawler.name} settings`} onClose={onClose}>
      <form onSubmit={save} className="space-y-6">
        {error && <Notice tone="danger">{error}</Notice>}
        <section className="space-y-3">
          <h3 className="font-semibold">Schedule</h3>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={config.scheduled} onChange={(e) => setConfig({ ...config, scheduled: e.target.checked })} />
            Sync automatically
          </label>
          <Field label="How often">
            <select className={inputStyle} value={config.intervalHours} disabled={!config.scheduled}
              onChange={(e) => setConfig({ ...config, intervalHours: Number(e.target.value) })}>
              {[...new Set([...INTERVALS, config.intervalHours])].sort((a, b) => a - b).map((h) => (
                <option key={h} value={h}>{h === 1 ? 'Every hour' : h === 24 ? 'Once a day' : `Every ${h} hours`}</option>
              ))}
            </select>
          </Field>
          {crawler.manifest.quick && (
            <Field label="In between" hint="A quick look at today, new activities and the plan: a few requests, so your dashboard and the coach are up to date. Look again on the dashboard also asks for one.">
              <select className={inputStyle} value={config.quickMinutes ?? crawler.manifest.quick.defaultMinutes} disabled={!config.scheduled}
                onChange={(e) => setConfig({ ...config, quickMinutes: Number(e.target.value) })}>
                {[0, 5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m === 0 ? 'No quick sync' : `Every ${m} minutes`}</option>)}
              </select>
            </Field>
          )}
          <Field label="History from" hint="Leave empty to go back as far as there is data.">
            <input className={inputStyle} type="date" value={config.historyFrom ?? ''}
              onChange={(e) => setConfig({ ...config, historyFrom: e.target.value || null })} />
          </Field>
        </section>
        <section>
          <h3 className="font-semibold">What to fetch</h3>
          <p className="text-xs text-text-muted mb-3">Switching something off keeps what is already stored. Changes apply from the next sync.</p>
          <div className="space-y-3">
            {crawler.manifest.groups.map((g) => {
              const blocked = g.needs && off.has(g.needs);
              return (
                <label key={g.id} className="flex gap-3 text-sm">
                  <input type="checkbox" className="mt-1" checked={!off.has(g.id) && !blocked} disabled={g.required || blocked} onChange={() => toggle(g.id)} />
                  <span>
                    <span className="font-medium">{g.label}</span> {g.required && <Badge>Always on</Badge>}
                    <span className="block text-xs text-text-muted">{g.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>
        <Buttons><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></Buttons>
      </form>
    </Modal>
  );
}

const Buttons = ({ children }) => <div className="flex justify-end gap-2 pt-2">{children}</div>;
