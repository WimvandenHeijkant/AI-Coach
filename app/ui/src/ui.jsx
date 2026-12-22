import { useEffect, useRef } from 'react';

const VARIANTS = {
  primary: 'bg-primary hover:bg-primary-hover text-white border-transparent',
  subtle: 'bg-surface hover:bg-surface-raised text-text border-border',
  danger: 'bg-surface hover:bg-danger/10 text-danger border-danger/40',
};
export const Button = ({ variant = 'subtle', className = '', ...props }) => (
  <button type="button" {...props}
    className={`px-3 py-1.5 rounded border text-sm font-medium whitespace-nowrap disabled:opacity-50 ${VARIANTS[variant]} ${className}`} />
);

const TONES = {
  success: 'bg-success/10 text-success', warning: 'bg-warning/10 text-warning', danger: 'bg-danger/10 text-danger',
  info: 'bg-info/10 text-info', neutral: 'bg-surface-raised text-text-muted border border-border',
};
export const Badge = ({ tone = 'neutral', children }) => (
  <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>
);

const NOTICES = {
  danger: 'bg-danger/10 border-danger/30 text-danger', warning: 'bg-warning/10 border-warning/30 text-warning',
  info: 'bg-info/10 border-info/30 text-info', success: 'bg-success/10 border-success/30 text-success',
};
export const Notice = ({ tone = 'info', children, className = '' }) => (
  <div role={tone === 'danger' ? 'alert' : 'status'} className={`p-3 border rounded-lg text-sm ${NOTICES[tone]} ${className}`}>{children}</div>
);

export const Card = ({ className = '', children }) => (
  <div className={`bg-surface border border-border dark:border-transparent rounded-xl ${className}`}>{children}</div>
);

export const inputStyle = 'w-full px-3 py-2 rounded border border-border bg-surface text-text text-sm';
export const Field = ({ label, hint, children }) => (
  <label className="block">
    <span className="block text-sm font-medium mb-1">{label}</span>
    {children}
    {hint && <span className="block text-xs text-text-muted mt-1">{hint}</span>}
  </label>
);

export function Modal({ title, onClose, wide, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={title}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? 'max-w-4xl' : 'max-w-lg'} max-h-[90vh] bg-surface text-text border border-border rounded-lg shadow-xl backdrop:bg-black/50`}>
      <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-border">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="px-2 text-xl leading-none text-text-muted hover:text-text">×</button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

// columns: [{ label, right, render(row) }]
export const Table = ({ columns, rows, rowKey, onOpen, empty }) => (
  <Card className="overflow-x-auto">
    <table className="w-full text-sm">
      <thead className="bg-surface-raised">
        <tr>{columns.map((c) => (
          <th key={c.label} className={`p-3 font-medium whitespace-nowrap ${c.right ? 'text-right' : 'text-left'}`}>{c.label}</th>
        ))}</tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((row) => (
          <tr key={rowKey(row)} className={onOpen ? 'hover:bg-surface-raised cursor-pointer' : ''} onClick={onOpen && (() => onOpen(row))}>
            {columns.map((c, i) => (
              <td key={c.label} className={`p-3 ${c.right ? 'text-right tabular-nums whitespace-nowrap' : ''}`}>
                {onOpen && i === 0
                  ? <button type="button" className="text-left text-primary dark:text-info hover:underline whitespace-nowrap"
                      onClick={(e) => { e.stopPropagation(); onOpen(row); }}>{c.render(row)}</button>
                  : c.render(row)}
              </td>
            ))}
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={columns.length} className="p-8 text-center text-text-muted">{empty}</td></tr>}
      </tbody>
    </table>
  </Card>
);

export const Pager = ({ offset, size, total, onChange }) => total > size && (
  <div className="flex items-center justify-end gap-3 mt-3 text-sm text-text-muted">
    <span>{offset + 1}–{Math.min(offset + size, total)} of {total}</span>
    <Button disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - size))}>Newer</Button>
    <Button disabled={offset + size >= total} onClick={() => onChange(offset + size)}>Older</Button>
  </div>
);
