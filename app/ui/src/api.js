import { useCallback, useEffect, useState } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`api/${path}`, {
      method,
      headers: { 'X-Requested-With': 'ai-coach', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('The server cannot be reached.');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) window.dispatchEvent(new Event('signed-out'));
  if (!res.ok) throw new Error(data?.error || `The server answered with an error (${res.status}).`);
  if (data === null) throw new Error('Unexpected answer. Your session may have expired: reload the page.');
  return data;
}

// Loads `path`, again when it changes, and every `every` ms if given.
// Old data stays visible while new data loads.
export function useApi(path, every) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(async () => {
    try {
      const data = await api(path);
      return { data, error: null };
    } catch (e) {
      return { error: e.message };
    }
  }, [path]);
  const reload = useCallback(async () => {
    const next = await load();
    setState((old) => ({ ...old, ...next }));
  }, [load]);
  useEffect(() => {
    let active = true;
    const tick = async () => {
      const next = await load();
      if (active) setState((old) => ({ ...old, ...next }));
    };
    tick();
    const timer = every && setInterval(() => { if (!document.hidden) tick(); }, every);
    return () => { active = false; clearInterval(timer); };
  }, [load, every]);
  return { ...state, reload };
}
