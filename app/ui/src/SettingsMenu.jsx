import { useEffect, useRef, useState } from 'react';

export function SettingsMenu({ name, dark, onTheme, signedIn, onSignOut }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!ref.current.contains(e.target)) setOpen(false); };
    const escape = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  const item = 'w-full text-left text-sm px-4 py-2.5 hover:bg-surface-raised';
  return (
    <div ref={ref} className="relative ml-auto">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="py-3 text-sm text-text-muted hover:text-text">
        {name ?? 'Settings'} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 w-64 bg-surface border border-border rounded-lg shadow-lg divide-y divide-border overflow-hidden">
          <button type="button" onClick={onTheme} className={item}>{dark ? 'Light' : 'Dark'} mode</button>
          {signedIn && <a href="#guide" onClick={() => setOpen(false)} className={`block ${item}`}>Goal and philosophy</a>}
          {signedIn && <a href="#settings" onClick={() => setOpen(false)} className={`block ${item}`}>Settings</a>}
          {onSignOut && <button type="button" onClick={onSignOut} className={item}>Sign out</button>}
        </div>
      )}
    </div>
  );
}
