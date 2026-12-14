import { HttpError } from '../lib/errors.ts';
import type { ErrorDetail, RecurrenceRule, RecurrenceType, SeriesRules, TimeOfDay, WeekKey } from '../types.ts';
import { isValidTimeOfDay } from './notifications.ts';
import { addDays, daysBetween, isValidDate, startOfWeek, weekKey, weekStart, weekdayOf } from './time.ts';

const RECURRENCE_TYPES: readonly RecurrenceType[] = [
  'once',
  'daily',
  'weekly',
  'weekly_days',
  'every_n_days',
  'weekly_flexible',
];

const TARGET_MIN = 1;
const TARGET_MAX = 10;
const INTERVAL_MIN = 2;
const INTERVAL_MAX = 365;
const OCCURRENCES_MIN = 1;
const OCCURRENCES_MAX = 1000;
const TITLE_MAX = 200;
const NOTE_MAX = 500;
const TIME_OF_DAY_VALUES: readonly TimeOfDay[] = ['morning', 'day', 'evening'];

/** Validated series fields as stored on the series document. */
export interface ValidatedSeries {
  title: string;
  targetCount: number;
  reminderTime: string | null;
  timeOfDay: TimeOfDay | null;
  note: string | null;
  recurrence: RecurrenceRule;
}

function invalid(details: unknown): HttpError {
  return new HttpError(400, 'validation_error', 'Некорректные данные', details);
}

function isRecurrenceType(value: unknown): value is RecurrenceType {
  return typeof value === 'string' && (RECURRENCE_TYPES as readonly string[]).includes(value);
}

function isTimeOfDay(value: unknown): value is TimeOfDay {
  return typeof value === 'string' && (TIME_OF_DAY_VALUES as readonly string[]).includes(value);
}

function isWeekday(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6;
}

function isStoppedOn(series: SeriesRules, date: string): boolean {
  return series.status === 'stopped' && series.stoppedOn !== null && date >= series.stoppedOn;
}

/**
 * 1-based occurrence number for `date`, or null when the rule does not occur
 * on that date. Counts from startDate without materialising anything.
 */
export function occurrenceIndex(series: SeriesRules, date: string): number | null {
  const rule = series.recurrence;
  if (!rule.startDate || !isValidDate(date)) return null;
  if (date < rule.startDate) return null;
  if (rule.endDate && date > rule.endDate) return null;
  if (isStoppedOn(series, date)) return null;

  const diff = daysBetween(rule.startDate, date);

  switch (rule.type) {
    case 'once':
      return diff === 0 ? 1 : null;

    case 'daily':
      return diff + 1;

    case 'weekly': {
      if (rule.weekday === null) return null;
      const offset = (rule.weekday - weekdayOf(rule.startDate) + 7) % 7;
      if (diff < offset) return null;
      if ((diff - offset) % 7 !== 0) return null;
      return (diff - offset) / 7 + 1;
    }

    case 'weekly_days': {
      const weekdays = rule.weekdays ?? [];
      if (weekdays.length === 0 || !weekdays.includes(weekdayOf(date))) return null;

      // Count matching weekdays in [startDate, date]: whole weeks plus the tail.
      const fullWeeks = Math.floor(diff / 7);
      let count = fullWeeks * weekdays.length;
      const tailStart = addDays(rule.startDate, fullWeeks * 7);
      for (let offset = 0; offset <= diff - fullWeeks * 7; offset += 1) {
        if (weekdays.includes(weekdayOf(addDays(tailStart, offset)))) count += 1;
      }
      return count;
    }

    case 'every_n_days':
      if (rule.intervalDays === null) return null;
      if (diff % rule.intervalDays !== 0) return null;
      return diff / rule.intervalDays + 1;

    default:
      return null;
  }
}

export function occursOn(series: SeriesRules, date: string): boolean {
  const index = occurrenceIndex(series, date);
  if (!index) return false;

  const max = series.recurrence.maxOccurrences;
  return !max || index <= max;
}

/** Matching dates in an inclusive range. Callers bound the range size. */
export function datesBetween(series: SeriesRules, from: string, to: string): string[] {
  const dates: string[] = [];
  if (from > to) return dates;

  for (let offset = 0; offset <= daysBetween(from, to); offset += 1) {
    const date = addDays(from, offset);
    if (occursOn(series, date)) dates.push(date);
  }
  return dates;
}

/** Weekly goals: the week of startDate and later weeks, respecting all stops. */
export function occursInWeek(series: SeriesRules, week: WeekKey): boolean {
  const rule = series.recurrence;
  if (rule.type !== 'weekly_flexible' || !rule.startDate) return false;

  const monday = weekStart(week);
  if (!monday) return false;
  if (monday < startOfWeek(rule.startDate)) return false;
  if (rule.endDate && monday > rule.endDate) return false;
  if (series.status === 'stopped' && series.stoppedOn !== null && monday >= series.stoppedOn) return false;

  if (rule.maxOccurrences) {
    const first = startOfWeek(rule.startDate);
    const index = Math.round(daysBetween(first, monday) / 7) + 1;
    if (index > rule.maxOccurrences) return false;
  }

  return true;
}

/** Unique ISO weeks covering an inclusive date range. */
export function weeksBetween(from: string, to: string): WeekKey[] {
  const weeks: WeekKey[] = [];
  if (from > to) return weeks;

  let cursor = startOfWeek(from);
  const last = startOfWeek(to);
  while (cursor <= last) {
    weeks.push(weekKey(cursor));
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

export function validateSeries(input: unknown, { today }: { today?: string | null } = {}): ValidatedSeries {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid([{ field: '_', message: 'Тело запроса должно быть объектом' }]);
  }

  const raw = input as Record<string, unknown>;
  const details: ErrorDetail[] = [];

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) {
    details.push({ field: 'title', message: 'Укажите название задания' });
  } else if (title.length > TITLE_MAX) {
    details.push({ field: 'title', message: `Название: максимум ${TITLE_MAX} символов` });
  }

  let targetCount = 1;
  if (raw.targetCount !== undefined) {
    if (
      typeof raw.targetCount !== 'number' ||
      !Number.isInteger(raw.targetCount) ||
      raw.targetCount < TARGET_MIN ||
      raw.targetCount > TARGET_MAX
    ) {
      details.push({ field: 'targetCount', message: `Цель: целое число от ${TARGET_MIN} до ${TARGET_MAX}` });
    } else {
      targetCount = raw.targetCount;
    }
  }

  let reminderTime: string | null = null;
  if (raw.reminderTime !== undefined && raw.reminderTime !== null && raw.reminderTime !== '') {
    if (!isValidTimeOfDay(raw.reminderTime)) {
      details.push({ field: 'reminderTime', message: 'Время напоминания в формате HH:MM' });
    } else {
      reminderTime = raw.reminderTime;
    }
  }

  let timeOfDay: TimeOfDay | null = null;
  if (raw.timeOfDay !== undefined && raw.timeOfDay !== null && raw.timeOfDay !== '') {
    if (!isTimeOfDay(raw.timeOfDay)) {
      details.push({ field: 'timeOfDay', message: `Время дня: ${TIME_OF_DAY_VALUES.join(', ')}` });
    } else {
      timeOfDay = raw.timeOfDay;
    }
  }

  let note: string | null = null;
  if (raw.note !== undefined && raw.note !== null && raw.note !== '') {
    if (typeof raw.note !== 'string') {
      details.push({ field: 'note', message: 'Заметка должна быть строкой' });
    } else {
      const trimmed = raw.note.trim();
      if (trimmed.length > NOTE_MAX) {
        details.push({ field: 'note', message: `Заметка: максимум ${NOTE_MAX} символов` });
      } else {
        note = trimmed || null;
      }
    }
  }

  const rule = raw.recurrence;
  const normalized: RecurrenceRule = {
    type: null,
    startDate: null,
    weekday: null,
    weekdays: null,
    intervalDays: null,
    endDate: null,
    maxOccurrences: null,
  };

  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
    details.push({ field: 'recurrence', message: 'Укажите правило повторения' });
  } else {
    const rec = rule as Record<string, unknown>;

    if (!isRecurrenceType(rec.type)) {
      details.push({ field: 'recurrence.type', message: `Тип: ${RECURRENCE_TYPES.join(', ')}` });
    } else {
      normalized.type = rec.type;
    }

    const startDate = rec.startDate ?? today;
    if (!isValidDate(startDate)) {
      details.push({ field: 'startDate', message: 'Дата начала в формате YYYY-MM-DD' });
    } else {
      normalized.startDate = startDate;
    }

    if (rec.type === 'weekly') {
      if (!isWeekday(rec.weekday)) {
        details.push({ field: 'weekday', message: 'День недели: 0 (пн) … 6 (вс)' });
      } else {
        normalized.weekday = rec.weekday;
      }
    }

    if (rec.type === 'weekly_days') {
      const weekdays = rec.weekdays;
      const valid =
        Array.isArray(weekdays) &&
        weekdays.length >= 1 &&
        weekdays.length <= 7 &&
        weekdays.every(isWeekday) &&
        new Set(weekdays).size === weekdays.length;
      if (!valid) {
        details.push({ field: 'weekdays', message: 'Дни недели: массив 0 (пн) … 6 (вс), без повторов' });
      } else {
        normalized.weekdays = [...(weekdays as number[])].sort((a, b) => a - b);
      }
    }

    if (rec.type === 'every_n_days') {
      if (
        typeof rec.intervalDays !== 'number' ||
        !Number.isInteger(rec.intervalDays) ||
        rec.intervalDays < INTERVAL_MIN ||
        rec.intervalDays > INTERVAL_MAX
      ) {
        details.push({ field: 'intervalDays', message: `Интервал: ${INTERVAL_MIN}–${INTERVAL_MAX} дней` });
      } else {
        normalized.intervalDays = rec.intervalDays;
      }
    }

    if (rec.type !== 'once') {
      if (rec.endDate !== undefined && rec.endDate !== null) {
        if (!isValidDate(rec.endDate)) {
          details.push({ field: 'endDate', message: 'Дата окончания в формате YYYY-MM-DD' });
        } else if (normalized.startDate && rec.endDate < normalized.startDate) {
          details.push({ field: 'endDate', message: 'Окончание раньше начала' });
        } else {
          normalized.endDate = rec.endDate;
        }
      }

      if (rec.maxOccurrences !== undefined && rec.maxOccurrences !== null) {
        if (
          typeof rec.maxOccurrences !== 'number' ||
          !Number.isInteger(rec.maxOccurrences) ||
          rec.maxOccurrences < OCCURRENCES_MIN ||
          rec.maxOccurrences > OCCURRENCES_MAX
        ) {
          details.push({ field: 'maxOccurrences', message: `Повторов: ${OCCURRENCES_MIN}–${OCCURRENCES_MAX}` });
        } else {
          normalized.maxOccurrences = rec.maxOccurrences;
        }
      }
    }
  }

  if (details.length) throw invalid(details);

  return { title, targetCount, reminderTime, timeOfDay, note, recurrence: normalized };
}
