// Settings for the whole app, in parts: the coach with the Claude API key, AI assistants, and sign-in.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import AssistantsPage from './AssistantsPage.jsx';
import { AuthPage } from './Auth.jsx';
import { number } from './format.js';
import { browserPlace } from './location.js';
import { Section } from './tiles.jsx';
import { Badge, Button, Field, inputStyle, Notice } from './ui.jsx';

const link = 'text-primary dark:text-info hover:underline';

// '#settings/assistants' opens that part.
export const PARTS = { '': ['Coach and API key', CoachSettings], assistants: ['AI assistants', AssistantsPage], authentication: ['Sign-in', AuthPage] };

export default function SettingsPage({ auth, path }) {
  const part = PARTS[path[0] ?? ''] ? path[0] ?? '' : '';
  const Part = PARTS[part][1];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>
      <nav className="flex gap-1 overflow-x-auto text-sm" aria-label="Parts of the settings">
        {Object.entries(PARTS).map(([id, [name]]) => (
          <a key={id} href={id ? `#settings/${id}` : '#settings'} aria-current={id === part ? 'page' : undefined}
            className={`px-3 py-1.5 rounded-full whitespace-nowrap ${id === part ? 'bg-surface-raised border border-border font-medium' : 'border border-transparent text-text-muted hover:text-text'}`}>{name}</a>
        ))}
      </nav>
      <Part auth={auth} />
    </div>
  );
}

function CoachSettings() {
  const [data, setData] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => { api('coach').then(setData, (e) => setError(e.message)); }, []);
  const send = async (path, method, body) => {
    setBusy(true);
    setError(null);
    try { setData(await api(`coach/${path}`, { method, body })); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6 max-w-2xl">
      {error && <Notice tone="danger">{error}</Notice>}
      {data && <><Key data={data} busy={busy} send={send} /><Coach settings={data.settings} busy={busy} set={(change) => send('settings', 'PUT', { ...data.settings, ...change })} /></>}
    </div>
  );
}

function Key({ data, busy, send }) {
  const [key, setKey] = useState(''), [editing, setEditing] = useState(false);
  const save = async (e) => { e.preventDefault(); if (await send('key', 'PUT', { key })) { setKey(''); setEditing(false); } };
  const remove = () => { if (window.confirm('Remove the Claude API key? The coach stops until you enter a new one.')) send('key', 'DELETE'); };
  return (
    <Section title={<span className="flex items-center gap-3">Claude API key {data.connected ? <Badge tone="success">Connected</Badge> : <Badge>Not set</Badge>}</span>} hint="One key for everything that uses Claude: the coach, and reading professional tests.">
      {data.connected && !editing ? (
        <div className="space-y-3 text-sm">
          <p>This month about ${number(data.month.dollars, 2)}: {data.month.messages} messages of the coach, {data.month.tests} tests read.</p>
          <p className="flex gap-2"><Button disabled={busy} onClick={() => setEditing(true)}>Change the key</Button><Button variant="danger" disabled={busy} onClick={remove}>Remove</Button></p>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <p className="text-sm">Create a key in the <a className={link} href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Claude Console</a> and enter it here. Setting a spending limit there is wise.</p>
          <Field label="API key" hint="Checked first, then kept in a file on your own server. Not in the database, and not shown again.">
            <input className={inputStyle} type="password" value={key} onChange={(e) => setKey(e.target.value)} required autoComplete="new-password" spellCheck="false" disabled={busy} />
          </Field>
          <div className="flex gap-2"><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking…' : 'Save key'}</Button>{editing && <Button onClick={() => setEditing(false)}>Cancel</Button>}</div>
        </form>
      )}
      <p className="text-xs text-text-muted mt-4">Each time the coach writes, your training, sleep, HRV, weight, notes, plan and your goal and philosophy go to Anthropic. Routes, places and personal details are left out, except for what you write yourself or what is in the name of an activity. A test you upload goes there as a whole.</p>
    </Section>
  );
}

const Coach = ({ settings, busy, set }) => (
  <Section title="Coach" className="space-y-5">
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={settings.automatic} disabled={busy} onChange={(e) => set({ automatic: e.target.checked })} />
      <span>Write by itself<span className="block text-xs text-text-muted">In the morning once HRV and sleep score are in, and after a training. Otherwise only when you ask.</span></span></label>
    <Field label="Language"><select className={inputStyle} value={settings.language} disabled={busy} onChange={(e) => set({ language: e.target.value })}><option value="nl">Nederlands</option><option value="en">English</option></select></Field>
    <p className="text-sm"><a className={link} href="#guide">Goal and philosophy</a><span className="block text-xs text-text-muted">What you train for and how you want to train. The coach reads it with every message.</span></p>
    <Place place={settings.place} disabled={busy} onChange={(place) => set({ place })} />
  </Section>
);

function Place({ place, disabled, onChange }) {
  const [name, setName] = useState(''), [found, setFound] = useState(null), [error, setError] = useState(null);
  const search = async (e) => {
    e.preventDefault();
    setError(null);
    try { setFound(await api(`coach/places?${new URLSearchParams({ name })}`)); } catch (err) { setError(err.message); }
  };
  const here = async () => {
    setError(null);
    try { onChange(await browserPlace()); } catch (e) { setError(e.message); }
  };
  if (place) {
    return (
      <div className="text-sm"><p className="font-medium mb-1">Weather for</p>
        <p>{place.name}{place.browser && ` (about ${number(place.latitude, 1)}, ${number(place.longitude, 1)})`} · <button type="button" disabled={disabled} className={link} onClick={() => onChange(null)}>{place.browser ? 'Type a place instead' : 'Change'}</button></p>
        {place.browser && <p className="text-xs text-text-muted mt-1">Follows your browser each time you open the dashboard, rounded to about 10 km.</p>}</div>
    );
  }
  return (
    <form onSubmit={search} className="space-y-2">
      <p className="text-sm font-medium">Weather</p>
      <Button variant="primary" disabled={disabled} onClick={here}>Use the location of this browser</Button>
      <Field label="Or type a place" hint=" Open-Meteo gets this place, rounded to about 10 km, and nothing else.">
        <span className="flex gap-2"><input className={inputStyle} value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={80} required /><Button type="submit">Search</Button></span>
      </Field>
      {error && <Notice tone="danger">{error}</Notice>}
      {found?.length === 0 && <p className="text-sm text-text-muted">No place with that name.</p>}
      {found?.map((p) => <button key={`${p.name} ${p.latitude} ${p.longitude}`} type="button" disabled={disabled} className={`block text-sm text-left ${link}`} onClick={() => { setFound(null); onChange(p); }}>{p.name}</button>)}
    </form>
  );
}
