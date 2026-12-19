// The small pictures of the dashboard: rings, bars, a night in stages and the training status over time.
import { Shape } from './charts.jsx';
import { dayMonth, daysBetween } from './dates.js';
import { duration, number, words } from './format.js';

// ── training status ──────────────────────────────────────────────────────
export const STATUS_COLORS = {
  productive: '#16a34a', maintaining: '#eab308', recovery: '#2b7fd9', strained: '#d12cc0', unproductive: '#ea580c',
  overreaching: '#dc2626', peaking: '#8b5cf6', detraining: '#8a8f98', no_status: '#6b7280', paused: '#6b7280',
};
const color = (status) => STATUS_COLORS[status] ?? '#6b7280';
export const statusName = (status) => words(status) || '–';

// Days in a row with the same status belong together.
export function stretches(balance) {
  const list = [];
  for (const { day, trainingStatus: status } of balance) {
    if (!status) continue;
    if (list.at(-1)?.status === status) list.at(-1).to = day; else list.push({ status, from: day, to: day });
  }
  return list.map((s) => ({ ...s, days: daysBetween(s.from, s.to) + 1 }));
}
export function StatusStrip({ balance, className = 'h-5' }) {
  const list = stretches(balance);
  return (
    <div className={`flex rounded-full overflow-hidden ${list.length < 60 ? 'gap-0.5' : ''} ${className}`} role="img" aria-label={`Training status: ${list.map((s) => `${statusName(s.status)} from ${dayMonth(s.from)}`).join(', ')}`}>
      {list.map((s) => <span key={s.from} title={`${statusName(s.status)}, ${dayMonth(s.from)} – ${dayMonth(s.to)}`} style={{ flex: `${s.days} 1 0`, background: color(s.status) }} />)}
    </div>
  );
}
export function StatusLegend({ balance }) {
  const total = new Map();
  for (const { trainingStatus: s } of balance) if (s) total.set(s, (total.get(s) ?? 0) + 1);
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
      {[...total].sort((a, b) => b[1] - a[1]).map(([s, n]) => <span key={s} className="flex items-center gap-1.5"><Dot status={s} /> {statusName(s)} {n} {n === 1 ? 'day' : 'days'}</span>)}
    </p>
  );
}
export const Dot = ({ status }) => <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color(status) }} />;

// ── HRV status: a shape as well as a colour ──────────────────────────────
export const HRV = {
  balanced: { label: 'Balanced', color: 'var(--mark-good)', shape: 'circle' },
  unbalanced: { label: 'Unbalanced', color: 'var(--mark-warn)', shape: 'square' },
  low: { label: 'Low', color: 'var(--mark-bad)', shape: 'triangle' },
  poor: { label: 'Poor', color: 'var(--mark-bad)', shape: 'triangle' },
  none: { label: 'No status', color: 'var(--ia-text-muted)', shape: 'circle' },
};
export const hrvKind = (status) => (HRV[status] ? status : 'none');
export const HrvMark = ({ status }) => { const k = HRV[hrvKind(status)]; return <svg width="12" height="12" aria-hidden="true" className="inline-block"><Shape shape={k.shape} x={6} y={6} r={5} color={k.color} /></svg>; };

// ── load focus ───────────────────────────────────────────────────────────
export const EFFORTS = {
  anaerobic: { label: 'Anaerobic', hint: 'Short and very hard, such as sprints', color: 'var(--effort-anaerobic)' },
  highAerobic: { label: 'High aerobic', hint: 'Tempo, threshold and VO2 max', color: 'var(--effort-high)' },
  lowAerobic: { label: 'Low aerobic', hint: 'Easy endurance and recovery', color: 'var(--effort-low)' },
};
export function FocusBars({ parts, names }) {
  const most = Math.max(1, ...parts.flatMap((p) => [p.load ?? 0, p.targetHigh ?? 0])), at = (v) => `${100 * v / most}%`;
  return (
    <div className={names ? 'space-y-5' : 'space-y-2.5'}>
      {parts.map((p) => (
        <div key={p.id} className={`grid items-center gap-x-3 text-sm tabular-nums ${names ? 'grid-cols-[7rem_3rem_1fr] sm:grid-cols-[16rem_4rem_1fr]' : 'grid-cols-[2rem_1fr]'}`}
          title={`${EFFORTS[p.id].label}: ${number(p.load)}${p.targetLow != null ? `, optimal ${number(p.targetLow)} to ${number(p.targetHigh)}` : ''}`}>
          {names && <span>{EFFORTS[p.id].label}<span className="hidden sm:block text-xs text-text-muted">{EFFORTS[p.id].hint}</span></span>}
          <span className={names ? 'text-right text-base font-semibold' : ''}>{!names && <span className="sr-only">{EFFORTS[p.id].label} </span>}{number(p.load)}</span>
          <span className="relative block h-3.5" aria-hidden="true">
            <span className="absolute inset-y-0.5 left-0 rounded-full min-w-2.5" style={{ width: at(p.load ?? 0), background: EFFORTS[p.id].color }} />
            {p.targetLow != null && p.targetHigh != null && <span className="absolute inset-y-0 rounded-full border border-dashed border-text" style={{ left: at(p.targetLow), width: at(p.targetHigh - p.targetLow) }} />}
          </span>
        </div>
      ))}
    </div>
  );
}
export const OptimalRange = () => <span className="flex items-center gap-2 text-xs text-text-muted"><span aria-hidden="true" className="w-7 h-3 rounded-full border border-dashed border-text" /> Optimal range</span>;

// ── sleep ────────────────────────────────────────────────────────────────
const STAGES = {
  deep: ['Deep', 'var(--sleep-deep)', 25], light: ['Light', 'var(--sleep-light)', 50], rem: ['REM', 'var(--sleep-rem)', 75], awake: ['Awake', 'var(--sleep-awake)', 100],
};
export function Hypnogram({ stages, className = 'h-24', legend }) {
  const { parts, seconds } = stages, total = (id) => parts.filter((p) => p.stage === id).reduce((n, p) => n + p.to - p.from, 0);
  const summary = Object.entries(STAGES).map(([id, [name]]) => `${name} ${duration(total(id))}`).join(', ');
  return (
    <div>
      <svg viewBox={`0 0 ${seconds} 100`} preserveAspectRatio="none" className={`block w-full ${className}`} role="img" aria-label={`Sleep stages: ${summary}`}>
        {parts.map((p) => { const [name, fill, h] = STAGES[p.stage]; return <rect key={p.from} x={p.from} y={100 - h} width={p.to - p.from} height={h} fill={fill}><title>{`${name}, ${duration(p.to - p.from)}`}</title></rect>; })}
      </svg>
      <div className="flex justify-between text-xs text-text-muted mt-1 tabular-nums"><span>{stages.start}</span><span>{stages.end}</span></div>
      {legend && <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm mt-3">{Object.entries(STAGES).map(([id, [name, fill]]) => <span key={id} className="flex items-center gap-1.5"><span aria-hidden="true" className="w-2.5 h-2.5 rounded-sm" style={{ background: fill }} /><span className="text-text-muted">{name}</span> {duration(total(id))}</span>)}</p>}
    </div>
  );
}

// ── ring ─────────────────────────────────────────────────────────────────
// gap: the part left open at the bottom, as for a gauge.
export function Ring({ value, most, color: stroke, gap = 0, children }) {
  const r = 42, round = 2 * Math.PI * r, whole = round * (1 - gap), part = whole * Math.min(1, Math.max(0, (value ?? 0) / most));
  return (
    <div className="relative w-28 mx-auto">
      <svg viewBox="0 0 100 100" aria-hidden="true" style={{ transform: `rotate(${90 + 180 * gap + (gap ? 0 : 180)}deg)` }}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--ia-border)" strokeWidth="7" strokeLinecap={gap ? 'round' : 'butt'} strokeDasharray={`${whole} ${round}`} />
        {part > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke={stroke} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${part} ${round}`} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

// ── how much of a planned session was done ───────────────────────────────
// A circle that fills up with the share of the planned time; with a ring around it when it was clearly more.
const FULL = 0.95, MORE = 1.1;
export const shareText = (share) => `${number(share * 100)}% of the planned time`;
export function DoneMark({ share, className = '' }) {
  const part = share >= FULL ? 1 : Math.max(0.04, share), more = share > MORE, r = more ? 4.2 : 6, angle = 2 * Math.PI * part;
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={`inline-block w-3.5 h-3.5 align-[-2px] ${className}`}>
      <circle cx="8" cy="8" r={more ? 7 : 6} fill="none" stroke="var(--mark-good)" strokeWidth="1.6" />
      {part === 1 ? <circle cx="8" cy="8" r={r} fill="var(--mark-good)" />
        : <path d={`M8 8V${8 - r}A${r} ${r} 0 ${part > 0.5 ? 1 : 0} 1 ${8 + r * Math.sin(angle)} ${8 - r * Math.cos(angle)}Z`} fill="var(--mark-good)" />}
    </svg>
  );
}

// The work blocks of a workout against the plan, in a few words.
export function workText(w) {
  if (!w?.planned) return null;
  if (w.planned === 1) return w.missing ? 'main block not done' : w.short ? 'main block too short' : w.hard ? 'harder than planned' : w.easy ? 'easier than planned' : 'as planned';
  const off = [['hard', 'too hard'], ['easy', 'too easy'], ['short', 'too short'], ['missing', 'not done']].filter(([k]) => w[k]).map(([k, text]) => `${w[k]} ${text}`);
  return `${w.good} of ${w.planned} blocks as planned${off.length ? ` (${off.join(', ')})` : ''}`;
}
