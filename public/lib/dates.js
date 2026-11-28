/** Calendar-date helpers for the UI. Dates are `YYYY-MM-DD` strings. */

const dayFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const weekdayFormatter = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', weekday: 'short' });
const monthFormatter = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', month: 'long', year: 'numeric' });

const zoneFormatters = new Map();

export function dayKey(date, timeZone = 'UTC') {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    zoneFormatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function todayIn(timeZone = 'UTC', now = new Date()) {
  return dayKey(now, timeZone);
}

export function addDays(dateStr, amount) {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function weekdayOf(dateStr) {
  return (new Date(`${dateStr}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

export function startOfWeek(dateStr) {
  return addDays(dateStr, -weekdayOf(dateStr));
}

export function startOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-01`;
}

export function endOfMonth(dateStr) {
  const [year, month] = dateStr.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

export function addMonths(dateStr, amount) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + amount, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const safeDay = Math.min(day, lastDay);
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), safeDay)).toISOString().slice(0, 10);
}

export function formatDay(dateStr) {
  return dayFormatter.format(new Date(`${dateStr}T12:00:00.000Z`));
}

export function formatWeekday(dateStr) {
  return weekdayFormatter.format(new Date(`${dateStr}T12:00:00.000Z`));
}

export function formatMonth(dateStr) {
  return monthFormatter.format(new Date(`${startOfMonth(dateStr)}T12:00:00.000Z`));
}

function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isValidDate(value) {
  if (!isDate(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
