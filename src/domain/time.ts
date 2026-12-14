/**
 * Calendar-date arithmetic. Dates are plain `YYYY-MM-DD` strings and are
 * compared lexicographically; all math uses UTC so DST never shifts a day.
 * Time zones only matter for "what is today" and for formatting.
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK_RE = /^(\d{4})-W(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const formatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let instance = formatters.get(timeZone);
  if (!instance) {
    instance = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timeZone, instance);
  }
  return instance;
}

function timeFormatter(timeZone: string): Intl.DateTimeFormat {
  let instance = timeFormatters.get(timeZone);
  if (!instance) {
    instance = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    timeFormatters.set(timeZone, instance);
  }
  return instance;
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function canonicalTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
    return resolved === value ? resolved : null;
  } catch {
    return null;
  }
}

export function isValidTimeZone(value: unknown): boolean {
  return canonicalTimeZone(value) !== null;
}

/** Calendar day of an instant in the given zone. */
export function dayKey(date: Date, timeZone = 'UTC'): string {
  const parts = formatter(timeZone).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function todayIn(timeZone = 'UTC', now = new Date()): string {
  return dayKey(now, timeZone);
}

/** Minutes since local midnight (0–1439) in the given zone. */
export function minutesInDay(date: Date, timeZone = 'UTC'): number {
  const parts = timeFormatter(timeZone).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return get('hour') * 60 + get('minute');
}

export function addDays(dateStr: string, amount: number): string {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Monday = 0 … Sunday = 6. */
export function weekdayOf(dateStr: string): number {
  return (new Date(`${dateStr}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

export function startOfWeek(dateStr: string): string {
  return addDays(dateStr, -weekdayOf(dateStr));
}

export function weekKey(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  const weekday = weekdayOf(dateStr);

  const thursday = new Date(date);
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 3);

  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);

  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function weekStart(week: string | null | undefined): string | null {
  const match = WEEK_RE.exec(String(week ?? ''));
  if (!match) return null;

  const year = Number(match[1]);
  const weekNumber = Number(match[2]);
  if (weekNumber < 1 || weekNumber > 53) return null;

  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Weekday = (jan4.getUTCDay() + 6) % 7;

  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - jan4Weekday + (weekNumber - 1) * 7);

  const key = monday.toISOString().slice(0, 10);
  return weekKey(key) === week ? key : null;
}

export function daysSince(from: Date, to: Date): number {
  return Math.max(1, Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1);
}

export function daysBetween(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  return Math.round((end - start) / DAY_MS);
}

export function eachDate(from: string, to: string): string[] {
  if (from > to) return [];
  const dates = [];
  for (let offset = 0; offset <= daysBetween(from, to); offset += 1) {
    dates.push(addDays(from, offset));
  }
  return dates;
}

export function isEditableDate(date: string, today: string): boolean {
  return date === today || date === addDays(today, -1);
}

export function previousWeekKey(week: string | null | undefined): string | null {
  const start = weekStart(week);
  return start ? weekKey(addDays(start, -7)) : null;
}

export function isFutureDay(date: string, today: string): boolean {
  return date > today;
}
