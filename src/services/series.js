import { validateSeries } from '../domain/recurrence.js';
import { isValidDate, todayIn, weekKey } from '../domain/time.js';
import { HttpError, forbidden, notFound } from '../lib/errors.js';

const hex = (id) => id.toHexString?.() ?? String(id);
const iso = (date) => (date ? date.toISOString() : null);

function toSeriesView(doc) {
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

export function createSeriesService({ series, days, weeks, clock = () => new Date() }) {
  async function loadOwned(user, id) {
    const doc = await series.findById(id);
    if (!doc || String(doc.userId) !== String(user._id)) throw notFound('Серия не найдена');
    return doc;
  }

  return {
    async create(user, input, { today }) {
      const normalized = validateSeries(input, { today });
      const now = clock();
      const doc = {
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

    async list(user) {
      const docs = await series.listForUser(user._id);
      return docs.map(toSeriesView);
    },

    /** Changes apply to future materialisation; open today/future instances follow. */
    async update(user, id, patch = {}) {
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
    async stop(user, id, { today, from = null }) {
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
      if (hasFrom) await days.deleteFrom(user._id, current._id, stopDate);
      else await days.deleteOpenFrom(user._id, current._id, stopDate);
      await days.purgeDeleted(user._id, current._id);
      await weeks.deleteOpenFrom(user._id, current._id, weekKey(stopDate));
      return toSeriesView(updated);
    },
  };
}
