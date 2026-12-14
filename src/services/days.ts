import { datesBetween, occursInWeek, weeksBetween } from '../domain/recurrence.ts';
import {
  addDays,
  dayKey,
  daysBetween,
  eachDate,
  isEditableDate,
  isFutureDay,
  isValidDate,
  todayIn,
  weekKey,
  weekStart,
} from '../domain/time.ts';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.ts';
import type { ObjectId } from 'mongodb';
import type { createSeriesRepo } from '../repos/series.ts';
import type { createDayInstancesRepo } from '../repos/dayInstances.ts';
import type { createWeekInstancesRepo } from '../repos/weekInstances.ts';
import type { createEventsRepo } from '../repos/events.ts';
import type {
  DayCell,
  DayInstanceDoc,
  DayInstanceRecord,
  DaySummary,
  DayView,
  RecurrenceType,
  TaskEventType,
  TaskView,
  TimeOfDay,
  UserRecord,
  WeekGoalView,
  WeekInstanceDoc,
  WeekInstanceRecord,
  WeekTaskView,
} from '../types.ts';

const MAX_RANGE_DAYS = 62;

const hex = (id: ObjectId | string): string => (typeof id === 'string' ? id : id.toHexString());
const iso = (date: Date | null): string | null => (date ? date.toISOString() : null);

function summarize(instances: DayInstanceDoc[]): DaySummary {
  const total = instances.length;
  const closed = instances.filter((item) => item.status === 'closed').length;
  const skipped = instances.filter((item) => item.status === 'skipped').length;
  return { total, closed, skipped, open: total - closed - skipped };
}

export interface TaskMeta {
  recurrenceType?: RecurrenceType | null;
  reminderTime?: string | null;
  timeOfDay?: TimeOfDay | null;
  note?: string | null;
}

function toTaskView(
  instance: DayInstanceRecord,
  { recurrenceType = null, reminderTime = null, timeOfDay = null, note = null }: TaskMeta = {},
): TaskView {
  return {
    id: hex(instance._id),
    seriesId: String(instance.seriesId),
    date: instance.date,
    title: instance.title,
    progress: instance.progress,
    targetCount: instance.targetCount,
    status: instance.status,
    recurrenceType,
    reminderTime,
    timeOfDay,
    note,
    completedAt: iso(instance.closedAt),
  };
}

function toWeekView(instance: WeekInstanceRecord): WeekTaskView {
  return {
    id: hex(instance._id),
    seriesId: String(instance.seriesId),
    week: instance.week,
    title: instance.title,
    status: instance.status,
    completedAt: iso(instance.completedAt),
  };
}

/**
 * Day service: lazy materialisation plus all reads/writes for a concrete day.
 * `clock` is injected; the user's time zone decides what "today" means.
 */
export function createDayService({
  series,
  days,
  weeks,
  events = null,
  clock = () => new Date(),
  maxRangeDays = MAX_RANGE_DAYS,
}: {
  series: ReturnType<typeof createSeriesRepo>;
  days: ReturnType<typeof createDayInstancesRepo>;
  weeks: ReturnType<typeof createWeekInstancesRepo>;
  events?: ReturnType<typeof createEventsRepo> | null;
  clock?: () => Date;
  maxRangeDays?: number;
}) {
  function todayFor(user: UserRecord): string {
    return todayIn(user.timezone ?? 'UTC', clock());
  }

  async function materialize(
    user: UserRecord,
    from: string,
    to: string,
    { weeksOnly = false }: { weeksOnly?: boolean } = {},
  ) {
    const span = daysBetween(from, to) + 1;
    if (!Number.isFinite(span) || span < 1) {
      throw new HttpError(400, 'invalid_range', 'Некорректный диапазон дат');
    }
    if (span > maxRangeDays) {
      throw new HttpError(400, 'invalid_range', `Диапазон: не больше ${maxRangeDays} дней`);
    }

    const now = clock();
    const registeredOn = user.createdAt ? dayKey(new Date(user.createdAt), user.timezone ?? 'UTC') : null;
    const active = await series.activeForUser(user._id);

    const dayDocs: DayInstanceDoc[] = [];
    const weekDocs: WeekInstanceDoc[] = [];
    const weekKeys = weeksBetween(from, to);

    for (const item of active) {
      if (item.recurrence.type === 'weekly_flexible') {
        for (const week of weekKeys) {
          if (!occursInWeek(item, week)) continue;
          weekDocs.push({
            userId: user._id,
            seriesId: item._id,
            week,
            title: item.title,
            status: 'open',
            completedAt: null,
            createdAt: now,
            updatedAt: now,
          });
        }
        continue;
      }

      if (weeksOnly) continue;

      for (const date of datesBetween(item, from, to)) {
        if (registeredOn && date < registeredOn) continue;
        dayDocs.push({
          userId: user._id,
          seriesId: item._id,
          date,
          title: item.title,
          targetCount: item.targetCount,
          progress: 0,
          status: 'open',
          closedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    if (dayDocs.length > 0) await days.upsertMany(dayDocs);
    if (weekDocs.length > 0) await weeks.upsertMany(weekDocs);
  }

  async function materializeWeeks(user: UserRecord, from: string, to: string) {
    await materialize(user, from, to, { weeksOnly: true });
  }

  async function getDay(user: UserRecord, date: string): Promise<DayView> {
    await materialize(user, date, date);

    const [instances, weekGoals] = await Promise.all([
      days.findByDay(user._id, date),
      weeks.findByWeek(user._id, weekKey(date)),
    ]);

    const seriesDocs = await series.findByIds([...new Set(instances.map((instance) => String(instance.seriesId)))]);
    const metaBySeries = new Map<string, TaskMeta>(
      seriesDocs.map((doc) => [
        String(doc._id),
        {
          recurrenceType: doc.recurrence?.type ?? null,
          reminderTime: doc.reminderTime ?? null,
          timeOfDay: doc.timeOfDay ?? null,
          note: doc.note ?? null,
        },
      ]),
    );

    const summary = summarize(instances);
    const today = todayFor(user);

    return {
      date,
      today,
      editable: isEditableDate(date, today),
      tasks: instances.map((instance) => toTaskView(instance, metaBySeries.get(String(instance.seriesId)) ?? {})),
      weeklyGoals: weekGoals.map(toWeekView),
      summary,
      isClosed: summary.total > 0 && summary.open === 0,
    };
  }

  async function getRange(user: UserRecord, from: string, to: string): Promise<DayCell[]> {
    await materialize(user, from, to);

    const rows = await days.summaries(user._id, from, to);
    const byDate = new Map(rows.map((row) => [row._id, row]));

    return eachDate(from, to).map((date) => {
      const row = byDate.get(date);
      const total = row?.total ?? 0;
      const closed = row?.closedCount ?? 0;
      const skipped = row?.skipped ?? 0;
      const open = total - closed - skipped;

      return {
        date,
        total,
        closed,
        skipped,
        open,
        status: total === 0 ? 'empty' : open === 0 ? 'closed' : 'open',
      };
    });
  }

  async function getWeek(user: UserRecord, week: string): Promise<WeekGoalView> {
    const monday = weekStart(week);
    if (!monday) throw new HttpError(400, 'invalid_week', 'Неделя в формате YYYY-Www');

    await materializeWeeks(user, monday, addDays(monday, 6));

    const goals = await weeks.findByWeek(user._id, week);
    const today = todayFor(user);

    return {
      week,
      start: monday,
      end: addDays(monday, 6),
      today,
      editable: week === weekKey(today),
      goals: goals.map(toWeekView),
    };
  }

  interface InstanceRepo<T> {
    findById(id: ObjectId | string): Promise<T | null>;
  }

  async function loadOwnedInstance<T extends { userId: ObjectId; status: string }>(
    repo: InstanceRepo<T>,
    id: string,
    userId: ObjectId,
  ): Promise<T> {
    const instance = await repo.findById(id);
    if (!instance || String(instance.userId) !== String(userId) || instance.status === 'deleted') {
      throw notFound('Задание не найдено');
    }
    return instance;
  }

  function assertEditableDay(instance: { date: string }, today: string): void {
    if (isFutureDay(instance.date, today)) {
      throw forbidden('Этот день ещё не наступил', 'future_day_readonly');
    }
    if (!isEditableDate(instance.date, today)) {
      throw forbidden('Правка доступна только за сегодня и вчера', 'past_day_readonly');
    }
  }

  async function record(
    instance: DayInstanceRecord,
    type: TaskEventType,
    extra: { delta?: number; from?: string; to?: string } = {},
  ) {
    if (!events) return;
    await events.record({
      userId: instance.userId,
      seriesId: instance.seriesId,
      instanceId: instance._id,
      date: instance.date,
      week: null,
      type,
      ...extra,
      at: clock(),
    });
  }

  async function changeProgress(user: UserRecord, instanceId: string, delta: number): Promise<TaskView> {
    const instance = await loadOwnedInstance(days, instanceId, user._id);
    const today = todayFor(user);
    assertEditableDay(instance, today);

    if (!Number.isInteger(delta) || delta === 0) {
      throw badRequest('validation_error', 'Некорректные данные', [
        { field: 'delta', message: 'delta должен быть ненулевым целым числом' },
      ]);
    }

    const updated = await days.adjustProgress({
      id: instance._id,
      userId: user._id,
      delta,
      now: clock(),
    });

    if (!updated) {
      const current = await days.findById(instance._id);
      if (!current) throw notFound('Задание не найдено');
      if (delta > 0 && current.status === 'closed') {
        throw new HttpError(409, 'already_closed', 'Задание уже закрыто');
      }
      return toTaskView(current);
    }

    const eventType =
      delta > 0
        ? updated.status === 'closed'
          ? 'completed'
          : 'progress'
        : instance.status === 'closed'
          ? 'reopened'
          : 'progress';

    await record(updated, eventType, { delta });
    return toTaskView(updated);
  }

  async function skip(user: UserRecord, instanceId: string): Promise<TaskView> {
    const instance = await loadOwnedInstance(days, instanceId, user._id);
    const today = todayFor(user);
    assertEditableDay(instance, today);

    if (instance.status === 'closed') {
      throw new HttpError(409, 'already_closed', 'Задание уже закрыто');
    }
    if (instance.status === 'skipped') return toTaskView(instance);

    const updated = await days.updateById(instance._id, { status: 'skipped', updatedAt: clock() });
    if (!updated) throw notFound('Задание не найдено');
    await record(updated, 'skipped');
    return toTaskView(updated);
  }

  async function moveInstance(user: UserRecord, instanceId: string, date: string): Promise<TaskView> {
    if (!isValidDate(date)) {
      throw badRequest('invalid_date', 'Дата в формате YYYY-MM-DD');
    }

    const instance = await loadOwnedInstance(days, instanceId, user._id);
    const today = todayFor(user);
    const now = clock();

    if (instance.status !== 'open') {
      throw new HttpError(409, 'not_open', 'Перенести можно только открытое задание');
    }
    if (instance.date < today) {
      throw forbidden('Перенести можно только сегодняшнее или будущее задание', 'past_day_readonly');
    }
    if (date < today) {
      throw forbidden('Перенести можно только на сегодня или будущее', 'past_day_readonly');
    }
    if (date === instance.date) {
      throw badRequest('validation_error', 'Некорректные данные', [
        { field: 'date', message: 'Новая дата должна отличаться от текущей' },
      ]);
    }

    const seriesDoc = await series.findById(instance.seriesId);
    const existing = await days.findBySeriesDate(user._id, instance.seriesId, date);
    let moved;

    if (seriesDoc?.recurrence?.type === 'once') {
      if (existing) {
        throw new HttpError(409, 'target_occupied', 'На этот день уже есть это задание');
      }
      moved = await days.updateById(instance._id, { date, updatedAt: now });
      if (!moved) throw notFound('Задание не найдено');
      await series.update(seriesDoc._id, { 'recurrence.startDate': date, updatedAt: now });
    } else {
      if (existing && existing.status !== 'deleted') {
        throw new HttpError(409, 'target_occupied', 'На этот день уже есть это задание');
      }

      const copy: DayInstanceDoc = {
        userId: instance.userId,
        seriesId: instance.seriesId,
        date,
        title: instance.title,
        targetCount: instance.targetCount,
        progress: instance.progress,
        status: 'open',
        closedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      if (existing) {
        moved = await days.updateById(existing._id, { ...copy, deletedAt: null });
      } else {
        moved = await days.insert(copy);
      }
      if (!moved) throw notFound('Задание не найдено');

      const removed = await days.markDeleted(instance._id, user._id, now);
      if (!removed) {
        if (existing) {
          await days.updateById(existing._id, { status: 'deleted', deletedAt: now, updatedAt: now });
        } else {
          await days.deleteById(moved._id);
        }
        throw notFound('Задание не найдено');
      }
    }

    await record(moved, 'moved', { from: instance.date, to: date });
    return toTaskView(moved, { recurrenceType: seriesDoc?.recurrence?.type ?? null });
  }

  async function deleteInstance(user: UserRecord, instanceId: string): Promise<void> {
    const instance = await loadOwnedInstance(days, instanceId, user._id);

    const today = todayFor(user);
    if (instance.date < today) {
      throw forbidden('Удалять можно только сегодняшние и будущие задания', 'past_day_readonly');
    }

    const seriesDoc = await series.findById(instance.seriesId);
    await record(instance, 'deleted');

    const updated = await days.markDeleted(instance._id, user._id, clock());
    if (!updated) throw notFound('Задание не найдено');

    if (seriesDoc?.recurrence?.type === 'once' && seriesDoc.status !== 'stopped') {
      await series.stop(instance.seriesId, instance.date, clock());
    }
  }

  async function unskip(user: UserRecord, instanceId: string): Promise<TaskView> {
    const instance = await loadOwnedInstance(days, instanceId, user._id);
    const today = todayFor(user);
    assertEditableDay(instance, today);

    if (instance.status !== 'skipped') {
      throw new HttpError(409, 'not_skipped', 'Задание не было пропущено');
    }

    const status = instance.progress >= instance.targetCount ? 'closed' : 'open';
    const updated = await days.updateById(instance._id, {
      status,
      closedAt: status === 'closed' ? (instance.closedAt ?? clock()) : null,
      updatedAt: clock(),
    });
    if (!updated) throw notFound('Задание не найдено');
    await record(updated, 'unskipped');
    return toTaskView(updated);
  }

  async function setWeekStatus(user: UserRecord, instanceId: string, status: unknown): Promise<WeekTaskView> {
    if (status !== 'closed' && status !== 'open') {
      throw badRequest('validation_error', 'Некорректные данные', [
        { field: 'status', message: 'status должен быть "closed" или "open"' },
      ]);
    }

    const instance = await loadOwnedInstance(weeks, instanceId, user._id);
    const today = todayFor(user);
    const currentWeek = weekKey(today);

    if (instance.week < currentWeek) {
      throw forbidden('Прошлая неделя — только просмотр', 'past_week_readonly');
    }
    if (instance.week > currentWeek) {
      throw forbidden('Эта неделя ещё не наступила', 'future_week_readonly');
    }

    const updated = await weeks.updateById(instance._id, {
      status,
      completedAt: status === 'closed' ? clock() : null,
      updatedAt: clock(),
    });
    if (!updated) throw notFound('Задание не найдено');

    if (events) {
      await events.record({
        userId: updated.userId,
        seriesId: updated.seriesId,
        weekInstanceId: updated._id,
        week: updated.week,
        date: null,
        type: status === 'closed' ? 'completed' : 'reopened',
        at: clock(),
      });
    }

    return toWeekView(updated);
  }

  return {
    materialize,
    materializeWeeks,
    getDay,
    getRange,
    getWeek,
    changeProgress,
    skip,
    unskip,
    moveInstance,
    deleteInstance,
    setWeekStatus,
    todayFor,
  };
}

export type DayService = ReturnType<typeof createDayService>;
