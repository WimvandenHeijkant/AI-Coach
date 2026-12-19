// The training guide: goal and philosophy, as one Markdown text. Import a file, write it here, or let an assistant save it.
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { moment, number } from './format.js';
import { Markdown } from './markdown.jsx';
import { Section } from './tiles.jsx';
import { Button, Card, inputStyle, Notice } from './ui.jsx';

const link = 'text-primary dark:text-info hover:underline';
const by = (name) => (name === 'You' ? 'you' : name);

// To start the conversation with an assistant, in the language of the coach.
const REQUEST = {
  nl: `Help me mijn eigen trainingsgids te maken voor AI Coach: mijn doel en mijn trainingsfilosofie, in Markdown.

1. Lees eerst in AI Coach mijn huidige gids (get_training_guide), mijn overzicht, mijn trainingen van de laatste maanden en mijn testen.
2. Ik plak hieronder of hierna misschien de gids van een vriend. Gebruik die als voorbeeld voor de opbouw en de ideeën. Neem zijn doelen, zones, uren en getallen niet over: die moeten van mij zijn.
3. Stel me vragen, een paar tegelijk: wat ik wil bereiken en wanneer, waarom ik train, hoeveel tijd ik heb, wat bij mijn leven hoort (gezin, werk, sauna, yoga), hoe ik omga met intensiteit en herstel, wat ik doe bij ziekte of een slechte nacht, blessures, en hoe ik aangesproken wil worden. Zeg het als iets niet past bij mijn gegevens.
4. Schrijf daarna de gids, met de kopjes: Doel, Waarom, Uitgangspunten, Week en beschikbare tijd, Intensiteit, Herstel en wanneer ik rustiger aan doe, Kracht en overig, Wat ik van de coach wil. Kort en concreet: regels waarmee een coach elke dag een keuze kan maken.
5. Laat me de hele tekst zien en sla hem pas op met save_training_guide als ik akkoord ben.`,
  en: `Help me write my own training guide for AI Coach: my goal and my training philosophy, in Markdown.

1. First read my current guide (get_training_guide), my overview, my training of the last months and my tests in AI Coach.
2. I may paste the guide of a friend below or in my next message. Use it as an example for the structure and the ideas. Do not copy its goals, zones, hours and numbers: those have to be mine.
3. Ask me questions, a few at a time: what I want to reach and when, why I train, how much time I have, what belongs to my life (family, work, sauna, yoga), how I handle intensity and recovery, what I do when ill or after a bad night, injuries, and how I want to be spoken to. Tell me if something does not fit my data.
4. Then write the guide, with the headings: Goal, Why, Principles, Week and available time, Intensity, Recovery and when I take it easier, Strength and other, What I want from the coach. Short and concrete: rules a coach can use to make a choice every day.
5. Show me the whole text, and save it with save_training_guide only once I agree.`,
};

export default function GuidePage() {
  const [data, setData] = useState(null), [draft, setDraft] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
  const file = useRef(null);
  useEffect(() => { api('guide').then(setData, (e) => setError(e.message)); }, []);
  const attempt = async (action) => {
    setBusy(true); setError(null);
    try { await action(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const save = (text) => attempt(async () => { setData(await api('guide', { method: 'PUT', body: { text, replaces: data.version } })); setDraft(null); });
  const pick = (e) => {
    const [chosen] = e.target.files;
    e.target.value = '';   // so the same file can be chosen again
    if (!chosen) return;
    attempt(async () => {
      if (chosen.size > 1e6) throw new Error('This file is too large for a training guide.');
      const text = await chosen.text();
      if (/[\0\uFFFD]/.test(text)) throw new Error('This is not a plain text file. Save it as .md or .txt first.');
      setDraft(text);
    });
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${data.text}\n`], { type: 'text/markdown' }));
    Object.assign(document.createElement('a'), { href: url, download: 'training-guide.md' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const restore = (version) => attempt(async () => setDraft((await api(`guide/versions/${version}`)).text));
  const editing = draft !== null;
  return (
    <div className="max-w-3xl space-y-6">
      <div><h1 className="text-2xl font-bold">Goal and philosophy</h1>
        <p className="text-sm text-text-muted mt-2">What you train for and how you want to train. The coach reads it with every message, and so do ChatGPT and Claude when you ask them about your training.</p></div>
      {error && <Notice tone="danger">{error}</Notice>}
      <input ref={file} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" aria-label="Guide file" className="hidden" onChange={pick} />
      {data && (editing
        ? <Editor draft={draft} most={data.mostCharacters} busy={busy} onChange={setDraft} onSave={() => save(draft)} onCancel={() => setDraft(null)} />
        : <>
          <div className="flex flex-wrap gap-2">
            <Button variant={data.text ? 'subtle' : 'primary'} disabled={busy} onClick={() => file.current.click()}>Import a file</Button>
            <Button disabled={busy} onClick={() => setDraft(data.text)}>{data.text ? 'Edit' : 'Write or paste'}</Button>
            {data.text && <><Button onClick={download}>Download</Button>
              <Button variant="danger" disabled={busy} onClick={() => window.confirm('Remove the guide? Earlier versions stay below.') && save('')}>Remove</Button></>}
          </div>
          {data.text
            ? <Card className="p-5"><Markdown text={data.text} /><p className="mt-6 text-xs text-text-muted">Saved by {by(data.savedBy)}, {moment(data.savedAt)}</p></Card>
            : <Card className="p-8 text-center text-text-muted text-sm">No guide yet. Import a .md file, or make one in a conversation.</Card>}
        </>)}
      {data && !editing && <Chat text={REQUEST[data.language]} />}
      {data && !editing && data.versions.length > 1 && (
        <details className="text-sm"><summary className="cursor-pointer text-text-muted">Earlier versions ({data.versions.length - 1})</summary>
          <ul className="mt-3 space-y-2">{data.versions.slice(1).map((v) => (
            <li key={v.version}>{moment(v.savedAt)}, by {by(v.savedBy)} · {v.characters ? <>{number(v.characters)} characters · <button type="button" className={link} disabled={busy} onClick={() => restore(v.version)}>Open</button></> : 'removed'}</li>
          ))}</ul></details>
      )}
    </div>
  );
}

function Editor({ draft, most, busy, onChange, onSave, onCancel }) {
  const long = draft.length > most;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <textarea aria-label="Training guide" className={`${inputStyle} font-mono`} rows="24" required value={draft} onChange={(e) => onChange(e.target.value)} />
      {/* about 3.5 characters per token, at $4 per million tokens */}
      <p className={`text-xs ${long ? 'text-danger' : 'text-text-muted'}`}>{number(draft.length)} of at most {number(most)} characters. Adds about {number(draft.length / 3.5 * 4 / 1e4, 1)} dollar cents to each message of the coach.</p>
      <div className="flex gap-2"><Button type="submit" variant="primary" disabled={busy || long}>Save</Button><Button onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}

function Chat({ text }) {
  const [copied, setCopied] = useState(null);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied('Copied'), () => setCopied('Copying failed. Select the text below.'));
  return (
    <Section title="Make it in a conversation" hint="Paste this in ChatGPT or Claude, connected to AI Coach. Add the guide of someone else as an example if you have one. The result is saved here.">
      <p className="flex items-center gap-3 text-sm"><Button onClick={copy}>Copy the request</Button><span role="status">{copied}</span></p>
      <details className="mt-3 text-sm"><summary className="cursor-pointer text-text-muted">Show the request</summary><p className="mt-2 whitespace-pre-wrap">{text}</p></details>
    </Section>
  );
}
