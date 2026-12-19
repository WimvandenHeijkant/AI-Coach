import { useState } from 'react';
import { api } from './api.js';

// Training or movement: shows what it counts as, and why, and lets you change it.
export function CountsAs({ activity: a, onChanged }) {
  const [state, setState] = useState({ busy: false, error: null });
  const { as, by, reason, sure } = a.countsAs, automatic = by === 'automatic';
  const change = async (value) => {
    setState({ busy: true, error: null });
    try {
      await api(`data/activities/${a.source}/${encodeURIComponent(a.id)}/counts-as`, { method: 'PUT', body: { as: value } });
      await onChanged();
      setState({ busy: false, error: null });
    } catch (err) { setState({ busy: false, error: err.message }); }
  };
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <select aria-label={`${a.name ?? 'Activity'} counts as`} title={automatic ? `Proposal: ${reason}` : `Set by ${by}`} disabled={state.busy} value={as} onChange={(e) => change(e.target.value)}
        className="max-w-full px-1 py-0.5 rounded border border-border bg-surface text-text text-xs">
        <option value="training">Training{as === 'training' && !sure ? '?' : ''}</option>
        <option value="movement">Movement{as === 'movement' && !sure ? '?' : ''}</option>
        {!automatic && <option value="automatic">Use the proposal</option>}
      </select>
      {automatic && !sure && <button type="button" disabled={state.busy} onClick={() => change(as)} className="ml-1 text-xs text-primary dark:text-info hover:underline">Confirm</button>}
      {state.error && <span role="alert" className="block text-danger">{state.error}</span>}
    </span>
  );
}
