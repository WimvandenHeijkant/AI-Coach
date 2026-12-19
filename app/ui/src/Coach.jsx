// The coach: short messages by Claude, and its settings.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';
import { moment, number, weekday } from './format.js';
import { Badge, Button, Card, Field, inputStyle, Modal, Notice } from './ui.jsx';

const VERDICTS = { go: ['As planned', 'success'], easier: ['Take it easier', 'warning'], rest: ['Rest', 'danger'], well_done: ['Well done', 'success'], mixed: ['Partly as planned', 'warning'], off_plan: ['Not as planned', 'danger'] };
const KINDS = { morning: 'This morning', before: 'Before', after: 'After' };
const link = 'text-primary dark:text-info hover:underline';
const changed = () => window.dispatchEvent(new Event('coach-changed'));
const openSettings = () => window.dispatchEvent(new Event('coach-settings'));

// Follows the coach: asks whether there is something to say when opened, and looks often while it writes.
function useCoach() {
  const [state, setState] = useState({ data: null, error: null });
  const load = (path = 'coach', options) => api(path, options).then((data) => setState({ data, error: null }), (e) => setState((old) => ({ ...old, error: e.message })));
  useEffect(() => {
    const check = () => load('coach/check', { method: 'POST' });
    check();
    const timer = setInterval(() => { if (!document.hidden) check(); }, 5 * 60_000);
    window.addEventListener('coach-changed', check);
    return () => { clearInterval(timer); window.removeEventListener('coach-changed', check); };
  }, []);
  const busy = Boolean(state.data?.working);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => load(), 2000);
    return () => clearInterval(timer);
  }, [busy]);
  return { ...state, ask: (kind, about = null) => load('coach/messages', { method: 'POST', body: { kind, about } }) };
}

function Message({ message: m, small }) {
  const [label, tone] = VERDICTS[m.verdict] ?? [];
  return (
    <div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1">
        <span className="text-xs text-text-muted">{[KINDS[m.kind], m.aboutName].filter(Boolean).join(': ')} · {moment(m.createdAt)}</span>
        {label && <Badge tone={tone}>{label}</Badge>}
      </p>
      <h3 className={small ? 'font-semibold' : 'text-lg font-semibold leading-snug'}>{m.title}</h3>
      <p className={`mt-1 max-w-prose ${small ? 'text-sm' : ''}`}>{m.text}</p>
      {m.tips.length > 0 && <ul className="mt-2 space-y-1 text-sm max-w-prose">{m.tips.map((t, i) => <li key={i} className="flex gap-2"><span aria-hidden="true" className="text-brand">›</span>{t}</li>)}</ul>}
    </div>
  );
}
const Writing = () => <p role="status" className="text-sm text-text-muted animate-pulse">The coach is looking at your data. This takes a moment.</p>;
const Frame = ({ children }) => <Card className="p-4 sm:p-5 flex gap-4"><Icon name="coach" color="var(--ia-brand)" className="w-7 h-7 shrink-0" /><div className="min-w-0 flex-1 space-y-4">{children}</div></Card>;

export function CoachCard() {
  const { data, error, ask } = useCoach();
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : null;
  if (!data.connected) {
    return <Frame><p className="text-sm">Let Claude look at your night, your plan and your notes, and give you short advice each day. <button type="button" className={link} onClick={openSettings}>Set up the coach</button></p></Frame>;
  }
  const [latest, ...earlier] = data.messages, problem = error ?? data.problem;
  return (
    <Frame>
      {problem && !data.working && <Notice tone="warning">{problem}</Notice>}
      {data.working && <Writing />}
      {latest && <Message message={latest} />}
      {!latest && !data.working && <p className="text-sm text-text-muted">{data.waiting ? 'Your message for today comes once HRV and sleep score of last night are in.' : 'No message yet today.'}</p>}
      {earlier.length > 0 && <details className="text-sm"><summary className="cursor-pointer text-text-muted">Earlier today ({earlier.length})</summary><div className="mt-3 space-y-4">{earlier.map((m) => <Message key={m.id} message={m} small />)}</div></details>}
      <p className="flex flex-wrap gap-2">
        <Button disabled={Boolean(data.working)} onClick={() => ask('morning')}>{latest ? 'Look again' : 'Ask now'}</Button>
        {data.workouts.map((w) => <Button key={w.id} disabled={Boolean(data.working)} onClick={() => ask('before', w.id)} className="whitespace-normal text-left">Tips for {w.name}{w.day !== data.today && ` (${weekday(w.day)})`}</Button>)}
      </p>
    </Frame>
  );
}

// What the coach says about one activity.
export function CoachAbout({ id }) {
  const { data, ask } = useCoach();
  const [message, setMessage] = useState(null);
  const busy = data?.working;
  useEffect(() => { if (!busy) api(`coach/activity/${encodeURIComponent(id)}`).then((r) => setMessage(r.message), () => {}); }, [id, Boolean(busy)]);
  if (!data?.connected) return null;
  const mine = busy?.about === id;
  return (
    <Frame>
      {data.problem && !busy && <Notice tone="warning">{data.problem}</Notice>}
      {mine ? <Writing /> : message && <Message message={message} />}
      <Button disabled={Boolean(busy)} onClick={() => ask('after', id)}>{message ? 'Look again' : 'What does the coach think?'}</Button>
    </Frame>
  );
}

// ── settings ─────────────────────────────────────────────────────────────
export function CoachDialog({ onClose }) {
  const [data, setData] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false), [key, setKey] = useState(''), [editing, setEditing] = useState(false);
  useEffect(() => { api('coach').then(setData, (e) => setError(e.message)); }, []);
  const send = async (path, method, body) => {
    setBusy(true);
    setError(null);
    try { setData(await api(`coach/${path}`, { method, body })); changed(); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  };
  const save = async (e) => { e.preventDefault(); if (await send('key', 'PUT', { key })) { setKey(''); setEditing(false); } };
  const set = (change) => send('settings', 'PUT', { ...data.settings, ...change });
  return (
    <Modal title="Coach settings" onClose={onClose}>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {data && <div className="space-y-6">
        {data.connected && !editing ? (
          <div className="text-sm space-y-1">
            <p>Claude is connected. <button type="button" className={link} onClick={() => setEditing(true)}>Change the key</button> · <button type="button" disabled={busy} className="text-danger hover:underline" onClick={() => send('key', 'DELETE')}>Remove it</button></p>
            <p className="text-text-muted">This month: {data.month.messages} messages, about ${number(data.month.dollars, 2)}. Reading tests is not in this.</p>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-3">
            <p className="text-sm">Create a key in the <a className={link} href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Claude Console</a> and enter it here. Setting a spending limit there is wise.</p>
            <Field label="Claude API key" hint="Kept in a file on your own server. Not in the database, and not shown again.">
              <input className={inputStyle} type="password" value={key} onChange={(e) => setKey(e.target.value)} required autoComplete="new-password" spellCheck="false" disabled={busy} />
            </Field>
            <div className="flex gap-2 justify-end">{editing && <Button onClick={() => setEditing(false)}>Back</Button>}<Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking…' : 'Save key'}</Button></div>
            <p className="text-xs text-text-muted">With a key, your training, sleep, HRV, weight, notes and plan go to Anthropic each time a message is written. Routes, places and personal details are left out, except for what you write yourself or what is in the name of an activity.</p>
          </form>
        )}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={data.settings.automatic} disabled={busy} onChange={(e) => set({ automatic: e.target.checked })} />
          <span>Write by itself<span className="block text-xs text-text-muted">In the morning once HRV and sleep score are in, and after a training. Otherwise only when you ask.</span></span></label>
        <Field label="Language"><select className={inputStyle} value={data.settings.language} disabled={busy} onChange={(e) => set({ language: e.target.value })}><option value="nl">Nederlands</option><option value="en">English</option></select></Field>
        <Place place={data.settings.place} disabled={busy} onChange={(place) => set({ place })} />
      </div>}
    </Modal>
  );
}

function Place({ place, disabled, onChange }) {
  const [name, setName] = useState(''), [found, setFound] = useState(null), [error, setError] = useState(null);
  const search = async (e) => {
    e.preventDefault();
    setError(null);
    try { setFound(await api(`coach/places?${new URLSearchParams({ name })}`)); } catch (err) { setError(err.message); }
  };
  if (place) return <div className="text-sm"><p className="font-medium mb-1">Weather for</p><p>{place.name} · <button type="button" disabled={disabled} className={link} onClick={() => onChange(null)}>Remove</button></p></div>;
  return (
    <form onSubmit={search} className="space-y-2">
      <Field label="Place for the weather" hint="Optional. Open-Meteo gets this place, rounded to about 10 km, and nothing else.">
        <span className="flex gap-2"><input className={inputStyle} value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={80} required /><Button type="submit">Search</Button></span>
      </Field>
      {error && <Notice tone="danger">{error}</Notice>}
      {found?.length === 0 && <p className="text-sm text-text-muted">No place with that name.</p>}
      {found?.map((p) => <button key={`${p.name} ${p.latitude} ${p.longitude}`} type="button" disabled={disabled} className={`block text-sm text-left ${link}`} onClick={() => { setFound(null); onChange(p); }}>{p.name}</button>)}
    </form>
  );
}
