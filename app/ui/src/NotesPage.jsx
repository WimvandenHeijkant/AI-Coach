import { useState } from 'react';
import { api, useApi } from './api.js';
import { dayMonth } from './dates.js';
import { day, moment, words } from './format.js';
import { Badge, Button, Card, Field, inputStyle, Modal, Notice } from './ui.jsx';

const KINDS = ['feeling', 'illness', 'injury', 'training', 'sleep', 'life', 'goal', 'other'];
const SCORES = ['Very bad', 'Bad', 'Okay', 'Good', 'Very good'];
const now = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 10); };

export default function NotesPage() {
  const { data, error, reload } = useApi('notes', 15000);
  const [open, setOpen] = useState(null);   // a note, or {} for a new one
  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h1 className="text-2xl font-bold">Notes</h1>
        <Button variant="primary" onClick={() => setOpen({})}>Add note</Button>
      </div>
      <p className="text-sm text-text-muted mb-6">How you felt and why training went differently. You can also just tell ChatGPT or Claude; they save it here and come back to it.</p>
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {data?.length === 0 && <Card className="p-8 text-center text-text-muted text-sm">No notes yet.</Card>}
      <div className="space-y-3">{data?.map((n) => <Note key={n.id} note={n} onOpen={() => setOpen(n)} />)}</div>
      {open && <NoteDialog note={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

function Note({ note: n, onOpen }) {
  return (
    <Card className="p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{day(n.fromDay)}{n.toDay && n.toDay !== n.fromDay ? ` – ${day(n.toDay)}` : n.status === 'open' && !n.toDay ? ' – now' : ''}</strong>
        <Badge>{words(n.kind)}</Badge>
        {n.score && <Badge>{SCORES[n.score - 1]}</Badge>}
        {n.status === 'open' && <Badge tone="info">Ask again from {dayMonth(n.followUpOn)}</Badge>}
        {n.status === 'closed' && <Badge tone="success">Closed</Badge>}
        <Button className="ml-auto" onClick={onOpen}>Edit</Button>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words">{n.text}</p>
      {n.status === 'open' && n.followUpQuestion && <p className="mt-1 text-text-muted">Question: {n.followUpQuestion}</p>}
      {n.updates.filter((u) => u.text).map((u, i) => (
        <p key={i} className="mt-2 pl-3 border-l-2 border-border whitespace-pre-wrap break-words"><span className="text-text-muted">{moment(u.at)}: </span>{u.text}</p>
      ))}
      <p className="mt-2 text-xs text-text-muted">Saved by {n.createdBy === 'You' ? 'you' : n.createdBy}, {moment(n.createdAt)}</p>
    </Card>
  );
}

function NoteDialog({ note, onClose, onSaved }) {
  const isNew = !note.id;
  const [form, setForm] = useState({ kind: note.kind ?? 'feeling', text: note.text ?? '', fromDay: note.fromDay ?? now(), toDay: note.toDay ?? '',
    score: note.score ?? '', followUpOn: note.followUpOn ?? '', answer: '', close: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const send = async (path, options) => {
    setBusy(true); setError(null);
    try { await api(path, options); onSaved(); } catch (e) { setError(e.message); setBusy(false); }
  };
  const save = (e) => {
    e.preventDefault();
    const { text, answer, close, score, toDay, followUpOn, ...rest } = form;
    const body = { ...rest, ...(score && { score: Number(score) }), ...(toDay && { toDay }), ...(followUpOn && !close && { followUpOn }),
      ...(isNew ? { text } : { correctedText: text, ...(answer.trim() && { answer }), ...(close && { close }) }) };
    send(isNew ? 'notes' : `notes/${note.id}`, { method: isNew ? 'POST' : 'PUT', body });
  };
  return (
    <Modal title={isNew ? 'Add note' : 'Edit note'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="Note"><textarea className={inputStyle} rows="4" required maxLength="4000" value={form.text} onChange={set('text')} /></Field>
        {!isNew && <Field label="Add how it is now" hint="Optional. Added below the note."><textarea className={inputStyle} rows="2" maxLength="4000" value={form.answer} onChange={set('answer')} /></Field>}
        <div className="grid grid-cols-2 gap-4">
          <Field label="About"><select className={inputStyle} value={form.kind} onChange={set('kind')}>{KINDS.map((k) => <option key={k} value={k}>{words(k)}</option>)}</select></Field>
          <Field label="How you felt"><select className={inputStyle} value={form.score} onChange={set('score')}>{!note.score && <option value="">–</option>}{SCORES.map((s, i) => <option key={s} value={i + 1}>{s}</option>)}</select></Field>
          <Field label="From"><input className={inputStyle} type="date" required value={form.fromDay} onChange={set('fromDay')} /></Field>
          <Field label="To" hint="Empty for one day, or if it is not over."><input className={inputStyle} type="date" min={form.fromDay} required={Boolean(note.toDay)} value={form.toDay} onChange={set('toDay')} /></Field>
        </div>
        <Field label="Ask again from" hint="Your assistant then asks how it is."><input className={inputStyle} type="date" disabled={form.close} required={note.status === 'open' && !form.close} value={form.followUpOn} onChange={set('followUpOn')} /></Field>
        {note.status === 'open' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.close} onChange={set('close')} /> It is over, stop asking</label>}
        <div className="flex gap-2 justify-end">
          {!isNew && <Button variant="danger" className="mr-auto" disabled={busy} onClick={() => window.confirm('Delete this note? This cannot be undone.') && send(`notes/${note.id}`, { method: 'DELETE' })}>Delete</Button>}
          <Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
