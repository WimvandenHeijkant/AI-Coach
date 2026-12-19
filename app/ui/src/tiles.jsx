import { number } from './format.js';
import { Card } from './ui.jsx';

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
export const None = ({ children }) => <p className="text-sm text-text-muted">{children}</p>;

// The difference with the equally long period before, in words.
export const against = (now, before, unit = '', digits = 0) => {
  if (now == null || before == null) return null;
  const change = Number((now - before).toFixed(digits));
  return change === 0 ? 'Same as the period before' : `${change > 0 ? '+' : ''}${number(change, digits)}${unit} against the period before`;
};
