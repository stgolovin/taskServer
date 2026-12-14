import { HttpError } from '../lib/errors.js';
import { isValidTimeOfDay } from './notifications.js';
import { addDays, daysBetween, isValidDate, startOfWeek, weekKey, weekStart, weekdayOf } from './time.js';

const RECURRENCE_TYPES = Object.freeze(['once', 'daily', 'weekly', 'weekly_days', 'every_n_days', 'weekly_flexible']);

const TARGET_MIN = 1;
const TARGET_MAX = 10;
const INTERVAL_MIN = 2;
const INTERVAL_MAX = 365;
const OCCURRENCES_MIN = 1;
const OCCURRENCES_MAX = 1000;
const TITLE_MAX = 200;
const NOTE_MAX = 500;
const TIME_OF_DAY_VALUES = Object.freeze(['morning', 'day', 'evening']);

function invalid(details) {
  return new HttpError(400, 'validation_error', 'Некорректные данные', details);
}

function isStoppedOn(series, date) {
  return series.status === 'stopped' && series.stoppedOn && date >= series.stoppedOn;
}

/**
 * 1-based occurrence number for `date`, or null when the rule does not occur
 * on that date. Counts from startDate without materialising anything.
 */
export function occurrenceIndex(series, date) {
  const rule = series.recurrence;
  if (!rule || !isValidDate(date)) return null;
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
      if (diff % rule.intervalDays !== 0) return null;
      return diff / rule.intervalDays + 1;

    default:
      return null;
  }
}

export function occursOn(series, date) {
  const index = occurrenceIndex(series, date);
  if (!index) return false;

  const max = series.recurrence.maxOccurrences;
  return !max || index <= max;
}

/** Matching dates in an inclusive range. Callers bound the range size. */
export function datesBetween(series, from, to) {
  const dates = [];
  if (from > to) return dates;

  for (let offset = 0; offset <= daysBetween(from, to); offset += 1) {
    const date = addDays(from, offset);
    if (occursOn(series, date)) dates.push(date);
  }
  return dates;
}

/** Weekly goals: the week of startDate and later weeks, respecting all stops. */
export function occursInWeek(series, week) {
  const rule = series.recurrence;
  if (!rule || rule.type !== 'weekly_flexible') return false;

  const monday = weekStart(week);
  if (!monday) return false;
  if (monday < startOfWeek(rule.startDate)) return false;
  if (rule.endDate && monday > rule.endDate) return false;
  if (series.status === 'stopped' && series.stoppedOn && monday >= series.stoppedOn) return false;

  if (rule.maxOccurrences) {
    const first = startOfWeek(rule.startDate);
    const index = Math.round(daysBetween(first, monday) / 7) + 1;
    if (index > rule.maxOccurrences) return false;
  }

  return true;
}

/** Unique ISO weeks covering an inclusive date range. */
export function weeksBetween(from, to) {
  const weeks = [];
  if (from > to) return weeks;

  let cursor = startOfWeek(from);
  const last = startOfWeek(to);
  while (cursor <= last) {
    weeks.push(weekKey(cursor));
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

export function validateSeries(input, { today } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid([{ field: '_', message: 'Тело запроса должно быть объектом' }]);
  }

  const details = [];

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    details.push({ field: 'title', message: 'Укажите название задания' });
  } else if (title.length > TITLE_MAX) {
    details.push({ field: 'title', message: `Название: максимум ${TITLE_MAX} символов` });
  }

  const targetCount = input.targetCount === undefined ? 1 : input.targetCount;
  if (!Number.isInteger(targetCount) || targetCount < TARGET_MIN || targetCount > TARGET_MAX) {
    details.push({ field: 'targetCount', message: `Цель: целое число от ${TARGET_MIN} до ${TARGET_MAX}` });
  }

  let reminderTime = null;
  if (input.reminderTime !== undefined && input.reminderTime !== null && input.reminderTime !== '') {
    if (!isValidTimeOfDay(input.reminderTime)) {
      details.push({ field: 'reminderTime', message: 'Время напоминания в формате HH:MM' });
    } else {
      reminderTime = input.reminderTime;
    }
  }

  let timeOfDay = null;
  if (input.timeOfDay !== undefined && input.timeOfDay !== null && input.timeOfDay !== '') {
    if (!TIME_OF_DAY_VALUES.includes(input.timeOfDay)) {
      details.push({ field: 'timeOfDay', message: `Время дня: ${TIME_OF_DAY_VALUES.join(', ')}` });
    } else {
      timeOfDay = input.timeOfDay;
    }
  }

  let note = null;
  if (input.note !== undefined && input.note !== null && input.note !== '') {
    if (typeof input.note !== 'string') {
      details.push({ field: 'note', message: 'Заметка должна быть строкой' });
    } else {
      const trimmed = input.note.trim();
      if (trimmed.length > NOTE_MAX) {
        details.push({ field: 'note', message: `Заметка: максимум ${NOTE_MAX} символов` });
      } else {
        note = trimmed || null;
      }
    }
  }

  const rule = input.recurrence;
  const normalized = {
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
    if (!RECURRENCE_TYPES.includes(rule.type)) {
      details.push({ field: 'recurrence.type', message: `Тип: ${RECURRENCE_TYPES.join(', ')}` });
    } else {
      normalized.type = rule.type;
    }

    const startDate = rule.startDate ?? today;
    if (!isValidDate(startDate)) {
      details.push({ field: 'startDate', message: 'Дата начала в формате YYYY-MM-DD' });
    } else {
      normalized.startDate = startDate;
    }

    if (rule.type === 'weekly') {
      if (!Number.isInteger(rule.weekday) || rule.weekday < 0 || rule.weekday > 6) {
        details.push({ field: 'weekday', message: 'День недели: 0 (пн) … 6 (вс)' });
      } else {
        normalized.weekday = rule.weekday;
      }
    }

    if (rule.type === 'weekly_days') {
      const weekdays = rule.weekdays;
      const valid =
        Array.isArray(weekdays) &&
        weekdays.length >= 1 &&
        weekdays.length <= 7 &&
        weekdays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) &&
        new Set(weekdays).size === weekdays.length;
      if (!valid) {
        details.push({ field: 'weekdays', message: 'Дни недели: массив 0 (пн) … 6 (вс), без повторов' });
      } else {
        normalized.weekdays = [...weekdays].sort((a, b) => a - b);
      }
    }

    if (rule.type === 'every_n_days') {
      if (
        !Number.isInteger(rule.intervalDays) ||
        rule.intervalDays < INTERVAL_MIN ||
        rule.intervalDays > INTERVAL_MAX
      ) {
        details.push({ field: 'intervalDays', message: `Интервал: ${INTERVAL_MIN}–${INTERVAL_MAX} дней` });
      } else {
        normalized.intervalDays = rule.intervalDays;
      }
    }

    if (rule.type !== 'once') {
      if (rule.endDate !== undefined && rule.endDate !== null) {
        if (!isValidDate(rule.endDate)) {
          details.push({ field: 'endDate', message: 'Дата окончания в формате YYYY-MM-DD' });
        } else if (normalized.startDate && rule.endDate < normalized.startDate) {
          details.push({ field: 'endDate', message: 'Окончание раньше начала' });
        } else {
          normalized.endDate = rule.endDate;
        }
      }

      if (rule.maxOccurrences !== undefined && rule.maxOccurrences !== null) {
        if (
          !Number.isInteger(rule.maxOccurrences) ||
          rule.maxOccurrences < OCCURRENCES_MIN ||
          rule.maxOccurrences > OCCURRENCES_MAX
        ) {
          details.push({ field: 'maxOccurrences', message: `Повторов: ${OCCURRENCES_MIN}–${OCCURRENCES_MAX}` });
        } else {
          normalized.maxOccurrences = rule.maxOccurrences;
        }
      }
    }
  }

  if (details.length) throw invalid(details);

  return { title, targetCount, reminderTime, timeOfDay, note, recurrence: normalized };
}
