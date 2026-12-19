import { Button, Card } from './ui.jsx';

export const Tile = ({ label, value, children }) => (
  <Card className="p-4">
    <div className="text-sm text-text-muted">{label}</div>
    <div className="text-2xl font-semibold mt-1">{value}</div>
    <div className="text-xs text-text-muted mt-1">{children}</div>
  </Card>
);
export const Section = ({ title, hint, className = '', children }) => (
  <Card className={`p-4 min-w-0 ${className}`}>
    <h2 className="font-semibold">{title}</h2>
    {hint && <p className="text-xs text-text-muted mt-0.5 mb-3">{hint}</p>}
    {children}
  </Card>
);
export const Choice = ({ label, options, value, onChange }) => (
  <div role="group" aria-label={label} className="flex gap-1">
    {options.map((o) => <Button key={o} variant={o === value ? 'primary' : 'subtle'} aria-pressed={o === value} onClick={() => onChange(o)}>{o}</Button>)}
  </div>
);
