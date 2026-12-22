// The coach: short messages by Claude.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';
import { duration, moment, weekday } from './format.js';
import { followBrowser } from './location.js';
import { Badge, Button, Card, Notice } from './ui.jsx';

const VERDICTS = { go: ['As planned', 'success'], easier: ['Take it easier', 'warning'], rest: ['Rest', 'danger'], well_done: ['Well done', 'success'], mixed: ['Partly as planned', 'warning'], off_plan: ['Not as planned', 'danger'] };
const KINDS = { morning: 'This morning', before: 'Before', after: 'After' };

// Follows the coach: asks whether there is something to say when opened, and looks often while it writes.
function useCoach() {
  const [state, setState] = useState({ data: null, error: null });
  const load = (path = 'coach', options) => api(path, options).then((data) => setState({ data, error: null }), (e) => setState((old) => ({ ...old, error: e.message })));
  useEffect(() => {
    const check = () => load('coach/check', { method: 'POST' });
    // first the location, so the first message has the right weather
    api('coach').then((data) => { setState({ data, error: null }); return data.connected && followBrowser(data.settings); }).catch(() => {}).then(check);
    const timer = setInterval(() => { if (!document.hidden) check(); }, 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  const busy = Boolean(state.data?.working);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => load(), 2000);
    return () => clearInterval(timer);
  }, [busy]);
  return { ...state, ask: (kind, about = null) => load('coach/messages', { method: 'POST', body: { kind, about } }) };
}

// A proposed workout in words: "10 min warm-up · 120–140 bpm".
const targetText = (t) => !t ? null : t.type === 'heartRate' ? `${t.low}–${t.high} bpm` : t.type === 'power' ? `${t.low}–${t.high} W` : `${t.slowest}–${t.fastest} /km`;
const stepText = (s) => [s.minutes ? `${Math.round(s.minutes * 10) / 10} min` : s.km ? `${s.km} km` : 'until lap', s.kind, targetText(s.target), s.note].filter(Boolean).join(' · ');
const totalMinutes = (steps) => steps.reduce((n, s) => (n == null ? null : s.repeat ? (totalMinutes(s.steps) == null ? null : n + s.repeat * totalMinutes(s.steps)) : s.minutes ? n + s.minutes : null), 0);

function Proposal({ reply: r, onSend, busy }) {
  const w = r.workout, minutes = totalMinutes(w.steps);
  const state = { waiting: 'On its way to Garmin', sending: 'On its way to Garmin', scheduled: 'In Garmin', failed: 'Garmin did not take it', removing: 'Being taken off Garmin', removed: 'Taken off Garmin' }[r.workoutStatus];
  return (
    <div className="mt-2 rounded border border-border p-3 text-sm">
      <p className="font-semibold">{w.name} <span className="font-normal text-text-muted">· {w.sport} · {weekday(w.day)} {w.day.slice(8)}-{w.day.slice(5, 7)}{minutes ? ` · ${duration(minutes * 60)}` : ''}</span></p>
      {w.description && <p className="text-text-muted">{w.description}</p>}
      <ol className="mt-1 space-y-0.5">{w.steps.map((s, i) => <li key={i}>{s.repeat ? <>{s.repeat} × <span className="text-text-muted">(</span>{s.steps.map(stepText).join(', then ')}<span className="text-text-muted">)</span></> : stepText(s)}</li>)}</ol>
      <p className="mt-2">{r.workoutId ? <span className={r.workoutStatus === 'failed' ? 'text-danger' : 'text-success'}>{state}</span>
        : <Button variant="primary" disabled={busy} onClick={() => onSend(r.id)}>Put in Garmin</Button>}</p>
    </div>
  );
}

// Answering the coach, under one message. "Okay" is only noted; everything else gets an answer of Claude.
const QUICK = { morning: ['Can it be easier?', 'Can we change this workout?'], before: ['Can it be easier?', 'Can we change this workout?'], after: ['It felt hard', 'It felt easy'] };
function Conversation({ message: m }) {
  const [replies, setReplies] = useState(m.replies ?? []), [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  useEffect(() => setReplies(m.replies ?? []), [m.id, m.replies?.length]);
  const run = async (path, body) => {
    setBusy(true); setError(null);
    try { setReplies((await api(path, { method: 'POST', body })).replies); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  };
  const send = async (words) => { if (await run(`coach/messages/${m.id}/replies`, { text: words })) setText(''); };
  const answered = replies.length > 0;
  return (
    <div className="mt-3 space-y-2 max-w-prose">
      {replies.map((r) => (r.role === 'athlete'
        ? <p key={r.id} className="ml-8 rounded bg-surface-raised px-3 py-2 text-sm"><span className="sr-only">You: </span>{r.text}</p>
        : <div key={r.id} className="text-sm"><p className="whitespace-pre-line"><span className="sr-only">Coach: </span>{r.text}</p>
          {r.notes?.length > 0 && <p className="text-xs text-text-muted">Saved as a note · <a href="#notes" className="text-primary dark:text-info hover:underline">notes</a></p>}
          {r.workout && <Proposal reply={r} busy={busy} onSend={(id) => run(`coach/replies/${id}/workout`)} />}</div>))}
      {busy && <p role="status" className="text-sm text-text-muted animate-pulse">The coach is thinking…</p>}
      {error && <Notice tone="danger">{error}</Notice>}
      {!answered && !busy && <p className="flex flex-wrap gap-2">
        {m.kind !== 'after' && <Button disabled={busy} onClick={() => run(`coach/messages/${m.id}/replies`, { okay: true })}>Okay, will do</Button>}
        {QUICK[m.kind].map((q) => <Button key={q} disabled={busy} onClick={() => send(q)}>{q}</Button>)}
      </p>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text); }}>
        <label className="sr-only" htmlFor={`answer-${m.id}`}>Answer the coach</label>
        <textarea id={`answer-${m.id}`} rows={1} maxLength={1000} value={text} disabled={busy} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) send(text); } }}
          placeholder={answered ? 'Answer…' : 'Answer the coach…'} className="flex-1 min-w-0 rounded border border-border bg-surface px-3 py-1.5 text-sm resize-y" />
        <Button type="submit" disabled={busy || !text.trim()}>Send</Button>
      </form>
    </div>
  );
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
      {!small && <Conversation message={m} />}
      {small && m.replies?.length > 0 && <p className="mt-1 text-xs text-text-muted">{m.replies.length} {m.replies.length === 1 ? 'answer' : 'answers'}</p>}
    </div>
  );
}
const Writing = ({ step }) => <p role="status" className="text-sm text-text-muted animate-pulse">{step === 'garmin' ? 'Getting the latest from Garmin first…' : 'The coach is looking at your data. This takes a moment.'}</p>;
const Frame = ({ children }) => <Card className="p-4 sm:p-5 flex gap-4"><Icon name="coach" color="var(--ia-brand)" className="w-7 h-7 shrink-0" /><div className="min-w-0 flex-1 space-y-4">{children}</div></Card>;

export function CoachCard() {
  const { data, error, ask } = useCoach();
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : null;
  if (!data.connected) {
    return <Frame><div><h2 className="text-lg font-semibold">Your coach is almost ready</h2><p className="mt-1 max-w-prose">Here you get short advice each day, from your night, your plan, your load and your notes. It only needs a Claude API key.</p></div>
      <a href="#settings" className="inline-block px-3 py-1.5 rounded text-sm font-medium bg-primary hover:bg-primary-hover text-white">Enter the API key</a></Frame>;
  }
  const [latest, ...earlier] = data.messages, problem = error ?? data.problem;
  return (
    <Frame>
      {problem && !data.working && <Notice tone="warning">{problem}</Notice>}
      {data.working && <Writing step={data.working.step} />}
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
      {mine ? <Writing step={busy?.step} /> : message && <Message message={message} />}
      <Button disabled={Boolean(busy)} onClick={() => ask('after', id)}>{message ? 'Look again' : 'What does the coach think?'}</Button>
    </Frame>
  );
}
