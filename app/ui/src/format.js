const nf = (digits) => new Intl.NumberFormat(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const number = (v, digits = 0) => (v == null ? '–' : nf(digits).format(v));
export const duration = (seconds) => {
  if (seconds == null) return '–';
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}`;
};
// A day without a time must not shift through time zones.
export const day = (iso) => (iso
  ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
export const weekday = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
export const moment = (iso) => (iso
  ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
export const words = (key) => {
  const s = (key ?? '').replaceAll('_', ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
