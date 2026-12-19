// Days are 'YYYY-MM-DD' strings, so time zones never shift them.
const parse = (day) => new Date(`${day}T00:00:00Z`);
const text = (date) => date.toISOString().slice(0, 10);
const show = (day, options) => parse(day).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' });

export const addDays = (day, n) => text(new Date(parse(day).getTime() + n * 86400e3));
export const monday = (day) => addDays(day, -((parse(day).getUTCDay() + 6) % 7));
export const addMonths = (day, n) => {
  const d = parse(day);
  return text(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
};
export const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / 86400e3);
export const weekNumber = (day) => {
  const thursday = addDays(monday(day), 3);
  return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
};
export const dayMonth = (day) => show(day, { day: 'numeric', month: 'short' });
export const shortWeekday = (day) => show(day, { weekday: 'short' });
export const monthName = (day, style = 'long') => show(day, { month: style });

export const days = (from, to) => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));

// The period of `view` (week, month, year) that contains `day`, with the buckets its chart shows.
export function period(view, day) {
  if (view === 'week') {
    const from = monday(day), to = addDays(from, 6);
    return { from, to, title: `Week ${weekNumber(from)}`, subtitle: `${dayMonth(from)} – ${dayMonth(to)} ${to.slice(0, 4)}`,
      buckets: days(from, to).map((d) => ({ from: d, to: d, label: shortWeekday(d), title: `${shortWeekday(d)} ${dayMonth(d)}` })) };
  }
  if (view === 'month') {
    const from = `${day.slice(0, 7)}-01`, to = addDays(addMonths(day, 1), -1), buckets = [];
    for (let start = from; start <= to; start = addDays(monday(start), 7)) {
      const end = addDays(monday(start), 6);
      buckets.push({ from: start, to: end < to ? end : to, label: `Wk ${weekNumber(start)}`, title: `Week ${weekNumber(start)}`, view: 'week' });
    }
    return { from, to, title: `${monthName(from)} ${from.slice(0, 4)}`, buckets };
  }
  const year = day.slice(0, 4);
  return { from: `${year}-01-01`, to: `${year}-12-31`, title: year,
    buckets: Array.from({ length: 12 }, (_, m) => {
      const from = addMonths(`${year}-01-01`, m);
      return { from, to: addDays(addMonths(from, 1), -1), label: monthName(from, 'short'), title: `${monthName(from)} ${year}`, view: 'month' };
    }) };
}
export const shift = (view, day, n) => (view === 'week' ? addDays(monday(day), 7 * n)
  : addMonths(view === 'month' ? day : `${day.slice(0, 4)}-01-01`, view === 'month' ? n : 12 * n));
