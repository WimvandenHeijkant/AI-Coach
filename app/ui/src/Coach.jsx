// The coach: short messages by Claude.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';
import { moment, weekday } from './format.js';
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
    return <Frame><div><h2 className="text-lg font-semibold">Your coach is almost ready</h2><p className="mt-1 max-w-prose">Here you get short advice each day, from your night, your plan, your load and your notes. It only needs a Claude API key.</p></div>
      <a href="#settings" className="inline-block px-3 py-1.5 rounded text-sm font-medium bg-primary hover:bg-primary-hover text-white">Enter the API key</a></Frame>;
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
