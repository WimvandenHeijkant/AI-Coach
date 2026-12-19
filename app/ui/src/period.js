// The period a chart shows: how long, and until when. No end means until today.
// With a start it is exactly start to end, such as a month that was selected in a chart.
import { addDays, addMonths, dayMonth, days, daysBetween, monday, monthName, shortWeekday } from './dates.js';

export const LENGTHS = [['1w', '1 week'], ['4w', '4 weeks'], ['3m', '3 months'], ['1y', '12 months'], ['3y', '3 years'], ['all', 'All']];
const MONTHS = { '1y': 12, '3y': 36 };
export const EVER = '0001-01-01';

export const localToday = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
};
const earlier = (a, b) => (a < b ? a : b);
const monthEnd = (day) => addDays(addMonths(day, 1), -1);

// Longer periods are whole weeks or months, so that no column is cut off at the start.
export function bounds({ length, end, start }, today) {
  const last = end ?? today;
  if (start) return { from: start, to: last };
  if (length === 'all') return { from: EVER, to: today };
  if (length === '1w') return { from: addDays(last, -6), to: last };
  if (length === '4w') return { from: addDays(last, -27), to: last };
  if (length === '3m') return { from: addDays(monday(last), -84), to: earlier(addDays(monday(last), 6), today) };
  return { from: addMonths(last, 1 - MONTHS[length]), to: earlier(monthEnd(last), today) };
}
const until = (day, today) => (day >= today ? null : day);
export const zoom = (period, length, today) => ({ length, end: until(length === 'all' ? today : bounds(period, today).to, today) });
export function move({ length, end, start }, n, today) {
  const last = end ?? today;
  if (start) {   // from month to month
    const month = addMonths(start, n);
    return { length, start: month, end: until(monthEnd(month), today) };
  }
  if (MONTHS[length]) return { length, end: until(monthEnd(addMonths(last, n * MONTHS[length])), today) };
  return { length, end: until(addDays(last, n * { '1w': 7, '4w': 28, '3m': 91 }[length]), today) };
}

// ── how to show it ───────────────────────────────────────────────────────
export const spanOf = (from, to) => daysBetween(from, to) + 1;
export const grainOf = (from, to, most = { day: 31, week: 100 }) => {
  const span = spanOf(from, to);
  return span <= most.day ? 'day' : span <= most.week ? 'week' : 'month';
};
const withYear = (day) => `${dayMonth(day)} ${day.slice(0, 4)}`;
export const title = (from, to) => (from.slice(0, 4) === to.slice(0, 4) ? `${dayMonth(from)} – ${withYear(to)}` : `${withYear(from)} – ${withYear(to)}`);

// One per day, week or month. `zoom` is the period to open when it is selected.
export function buckets(from, to, grain) {
  if (grain === 'day') {
    const week = spanOf(from, to) <= 8;
    return days(from, to).map((d) => ({ key: d, from: d, to: d, label: week ? shortWeekday(d) : dayMonth(d), title: `${shortWeekday(d)} ${withYear(d)}` }));
  }
  const list = [], months = grain === 'month', long = spanOf(from, to) > 400;
  for (let start = months ? addMonths(from, 0) : monday(from); start <= to; start = months ? addMonths(start, 1) : addDays(start, 7)) {
    const end = months ? monthEnd(start) : addDays(start, 6);
    list.push({ key: start, from: start, to: end, zoom: months ? { length: '4w', start, end } : { length: '1w', end },
      label: months ? `${monthName(start, 'short')}${long ? ` ${start.slice(2, 4)}` : ''}` : dayMonth(start),
      title: months ? `${monthName(start)} ${start.slice(0, 4)}` : `Week of ${withYear(start)}` });
  }
  return list;
}

export const average = (list, key) => {
  const values = list.map((r) => r[key]).filter((v) => v != null);
  return values.length ? values.reduce((n, v) => n + v, 0) / values.length : null;
};
// The rows of each bucket averaged; a bucket without rows has nulls.
export function perBucket(list, rows, keys) {
  const found = new Map(list.map((b) => [b.key, []]));
  let i = 0;
  for (const row of rows) {   // both are in order of day
    while (i < list.length - 1 && row.day > list[i].to) i += 1;
    if (row.day >= list[i].from && row.day <= list[i].to) found.get(list[i].key).push(row);
  }
  return list.map((b) => ({ ...b, rows: found.get(b.key), ...Object.fromEntries(keys.map((k) => [k, average(found.get(b.key), k)])) }));
}

// Labels for an axis with a position from 0 to 1: at most about 7.
export function axis(from, to) {
  const span = Math.max(daysBetween(from, to), 1), at = (day) => daysBetween(from, day) / span;
  if (span <= 100) {
    const step = Math.ceil(span / 7);
    return days(from, to).filter((_, i) => i % step === 0).map((d) => ({ x: at(d), label: span < 8 ? shortWeekday(d) : dayMonth(d) }));
  }
  const step = Math.ceil(span / 30.4 / 7), list = [];
  for (let m = addMonths(addDays(from, -1), 1); m <= to; m = addMonths(m, step)) list.push({ x: at(m), label: `${monthName(m, 'short')}${span > 400 ? ` ${m.slice(2, 4)}` : ''}` });
  return list;
}
