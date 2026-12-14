import { validateSeries } from '../domain/recurrence.ts';
import { isValidDate, todayIn, weekKey } from '../domain/time.ts';
import { HttpError, forbidden, notFound } from '../lib/errors.ts';
import type { ObjectId } from 'mongodb';
import type { createSeriesRepo } from '../repos/series.ts';
import type { createDayInstancesRepo } from '../repos/dayInstances.ts';
import type { createWeekInstancesRepo } from '../repos/weekInstances.ts';
import type { RecurrenceRule, SeriesDoc, SeriesRecord, SeriesView, TimeOfDay, UserRecord } from '../types.ts';

const hex = (id: ObjectId | string): string => (typeof id === 'string' ? id : id.toHexString());
const iso = (date: Date | null): string | null => (date ? date.toISOString() : null);

/** Editable subset of a series; every field is validated by `validateSeries`. */
export interface SeriesPatch {
  title?: string;
  targetCount?: number;
  reminderTime?: string | null;
  timeOfDay?: TimeOfDay | null;
  note?: string | null;
  recurrence?: Partial<RecurrenceRule>;
}

function toSeriesView(doc: SeriesRecord): SeriesView {
  return {
    id: hex(doc._id),
    title: doc.title,
    targetCount: doc.targetCount,
    reminderTime: doc.reminderTime ?? null,
    timeOfDay: doc.timeOfDay ?? null,
    note: doc.note ?? null,
    recurrence: doc.recurrence,
    status: doc.status,
    stoppedOn: doc.stoppedOn ?? null,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export function createSeriesService({
  series,
  days,
  weeks,
  clock = () => new Date(),
}: {
  series: ReturnType<typeof createSeriesRepo>;
  days: ReturnType<typeof createDayInstancesRepo>;
  weeks: ReturnType<typeof createWeekInstancesRepo>;
  clock?: () => Date;
}) {
  async function loadOwned(user: UserRecord, id: string): Promise<SeriesRecord> {
    const doc = await series.findById(id);
    if (!doc || String(doc.userId) !== String(user._id)) throw notFound('Серия не найдена');
    return doc;
  }

  return {
    async create(user: UserRecord, input: unknown, { today }: { today: string }): Promise<SeriesView> {
      const normalized = validateSeries(input, { today });
      const now = clock();
      const doc: SeriesDoc = {
        userId: user._id,
        ...normalized,
        status: 'active',
        stoppedOn: null,
        createdAt: now,
        updatedAt: now,
      };

      const created = await series.insert(doc);
      return toSeriesView(created);
    },

    async list(user: UserRecord): Promise<SeriesView[]> {
      const docs = await series.listForUser(user._id);
      return docs.map(toSeriesView);
    },

    /** Changes apply to future materialisation; open today/future instances follow. */
    async update(user: UserRecord, id: string, patch: SeriesPatch = {}): Promise<SeriesView> {
      const current = await loadOwned(user, id);
      const now = clock();

      const merged = {
        title: patch.title ?? current.title,
        targetCount: patch.targetCount ?? current.targetCount,
        reminderTime: Object.hasOwn(patch, 'reminderTime') ? patch.reminderTime : current.reminderTime,
        timeOfDay: Object.hasOwn(patch, 'timeOfDay') ? patch.timeOfDay : current.timeOfDay,
        note: Object.hasOwn(patch, 'note') ? patch.note : current.note,
        recurrence: { ...current.recurrence, ...(patch.recurrence ?? {}) },
      };

      const normalized = validateSeries(merged, { today: current.recurrence.startDate });
      const updated = await series.update(current._id, { ...normalized, updatedAt: now });
      if (!updated) throw notFound('Серия не найдена');

      const textChanged = normalized.title !== current.title || normalized.targetCount !== current.targetCount;
      if (textChanged) {
        const today = todayIn(user.timezone ?? 'UTC', now);
        await days.updateOpenFrom(user._id, current._id, today, {
          title: normalized.title,
          targetCount: normalized.targetCount,
          at: now,
        });
      }

      return toSeriesView(updated);
    },

    /** Stops from today: past instances stay, open ones from today disappear. */
    async stop(
      user: UserRecord,
      id: string,
      { today, from = null }: { today: string; from?: unknown },
    ): Promise<SeriesView> {
      const current = await loadOwned(user, id);
      const hasFrom = from !== null && from !== undefined;

      let stopDate = today;
      if (hasFrom) {
        if (!isValidDate(from)) {
          throw new HttpError(400, 'invalid_date', 'Дата в формате YYYY-MM-DD');
        }
        if (from < today) {
          throw forbidden('Остановить серию можно только с сегодняшнего дня или будущего', 'past_day_readonly');
        }
        stopDate = from;
      }

      if (current.status === 'stopped') {
        if (!hasFrom) throw new HttpError(409, 'already_stopped', 'Серия уже остановлена');
        await days.deleteFrom(user._id, current._id, stopDate);
        await days.purgeDeleted(user._id, current._id);
        await weeks.deleteOpenFrom(user._id, current._id, weekKey(stopDate));
        return toSeriesView(current);
      }

      const updated = await series.stop(current._id, stopDate, clock());
      if (!updated) throw notFound('Серия не найдена');
      if (hasFrom) await days.deleteFrom(user._id, current._id, stopDate);
      else await days.deleteOpenFrom(user._id, current._id, stopDate);
      await days.purgeDeleted(user._id, current._id);
      await weeks.deleteOpenFrom(user._id, current._id, weekKey(stopDate));
      return toSeriesView(updated);
    },
  };
}

export type SeriesService = ReturnType<typeof createSeriesService>;
