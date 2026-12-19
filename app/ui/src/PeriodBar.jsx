import { useState } from 'react';
import { bounds, EVER, LENGTHS, localToday, move, title, zoom } from './period.js';
import { Button } from './ui.jsx';

// `query` goes to the API, which answers with the days it covers. Charts follow that answer,
// so they never show one period with the data of another.
export function usePeriod(length) {
  const [period, setPeriod] = useState({ length, end: null });
  const today = localToday(), { from, to } = bounds(period, today);
  const open = (next) => setPeriod({ ...next, end: next.end >= today ? null : next.end });
  return { period, setPeriod, open, today, from, to, query: `from=${from}&to=${to}` };
}

// first: the earliest day there is. shown: { from, to } of the data on the screen.
export function PeriodBar({ control, label, first, shown }) {
  const { period, setPeriod, today, from, to } = control, all = period.length === 'all';
  const visible = from === EVER ? shown : { from, to };
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Period for ${label}`}>
      <span className="text-sm tabular-nums text-text-muted" aria-live="polite">{visible && title(visible.from, visible.to)}</span>
      <div className="flex gap-1">
        <Button aria-label="Earlier" title="Earlier" disabled={all || !first || from <= first} onClick={() => setPeriod(move(period, -1, today))}>‹</Button>
        <Button aria-label="Later" title="Later" disabled={to >= today} onClick={() => setPeriod(move(period, 1, today))}>›</Button>
        <Button disabled={to >= today} onClick={() => setPeriod({ length: period.length, end: null })}>Today</Button>
      </div>
      <div className="flex gap-1">
        {LENGTHS.map(([id, name]) => (
          <Button key={id} variant={id === period.length && !period.start ? 'primary' : 'subtle'} aria-pressed={id === period.length && !period.start} aria-label={name} title={name}
            className="px-2.5" onClick={() => setPeriod(zoom(period, id, today))}>{id === 'all' ? name : id}</Button>
        ))}
      </div>
    </div>
  );
}

export const SectionHeader = ({ name, children, ...bar }) => (
  <div className="flex flex-wrap items-center gap-3">
    <div className="mr-auto"><h2 className="text-xl font-bold">{name}</h2><p className="text-sm text-text-muted">{children}</p></div>
    <PeriodBar label={name.toLowerCase()} {...bar} />
  </div>
);
