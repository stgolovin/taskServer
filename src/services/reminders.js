import { normalizeNotificationSettings, timeToMinutes } from '../domain/notifications.js';
import { dayKey, minutesInDay } from '../domain/time.js';

const DAILY = 'daily';
const DEFAULT_MAX_ATTEMPTS = 5;

/** A reminder still has work to do when it was never sent or a retry is allowed. */
function isPending(existing, maxAttempts) {
  if (!existing) return true;
  return existing.status === 'failed' && (existing.attempts ?? 0) < maxAttempts;
}

/**
 * Reminder worker: one pass over users with notifications. Sends the daily
 * summary at the user's local time and, separately, a per-task reminder for
 * every active series that has `reminderTime`. The worker materialises the
 * user's local day first, so lazy materialisation does not hide reminders.
 */
export function createReminderService({
  users,
  days,
  subscriptions,
  reminders,
  sender,
  series = null,
  materialize = null,
  now = () => new Date(),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  logger = null,
} = {}) {
  function payloadFor(date, openCount) {
    return {
      title: 'Задачи',
      body: `Незакрытых задач: ${openCount}`,
      url: `/day/${date}`,
      tag: `daily-${date}`,
    };
  }

  function payloadForTask(date, title, seriesId) {
    return {
      title: 'Задачи',
      body: `«${title}» — ещё не выполнено`,
      url: `/day/${date}`,
      tag: `task-${String(seriesId)}-${date}`,
    };
  }

  async function deliver(user, date, type, payload, existing, summary, instant) {
    const devices = await subscriptions.listForUser(user._id);
    if (devices.length === 0) {
      await reminders.markStatus({
        userId: user._id,
        date,
        type,
        status: 'no_subscriptions',
        attempts: existing?.attempts ?? 0,
        at: instant,
      });
      summary.skipped += 1;
      return;
    }

    let delivered = 0;

    for (const device of devices) {
      const result = await sender.send(device, payload);
      if (result.delivered) {
        delivered += 1;
      } else if (result.gone) {
        await subscriptions.deleteById(device._id);
        summary.gone += 1;
      } else {
        logger?.warn('push delivery failed', {
          userId: String(user._id),
          date,
          type,
          statusCode: result.statusCode,
        });
      }
    }

    const attempts = (existing?.attempts ?? 0) + 1;
    const status = delivered > 0 ? 'sent' : 'failed';
    await reminders.markStatus({
      userId: user._id,
      date,
      type,
      status,
      attempts,
      sentAt: delivered > 0 ? instant : null,
      at: instant,
    });

    if (delivered > 0) summary.sent += 1;
    else summary.failed += 1;
  }

  async function handleDaily(user, date, existing, summary, instant) {
    if (existing && !isPending(existing, maxAttempts)) {
      summary.skipped += 1;
      return;
    }

    const openCount = await days.countOpen(user._id, date);
    if (openCount === 0) {
      await reminders.markStatus({
        userId: user._id,
        date,
        type: DAILY,
        status: 'empty',
        attempts: existing?.attempts ?? 0,
        at: instant,
      });
      summary.skipped += 1;
      return;
    }

    await deliver(user, date, DAILY, payloadFor(date, openCount), existing, summary, instant);
  }

  async function handleTask(user, date, seriesDoc, existing, summary, instant) {
    const type = `task:${String(seriesDoc._id)}`;
    if (existing && !isPending(existing, maxAttempts)) {
      summary.skipped += 1;
      return;
    }

    const instance = await days.findBySeriesDate(user._id, seriesDoc._id, date);
    if (!instance || instance.status === 'deleted') {
      await reminders.markStatus({
        userId: user._id,
        date,
        type,
        status: 'empty',
        attempts: existing?.attempts ?? 0,
        at: instant,
      });
      summary.skipped += 1;
      return;
    }

    if (instance.status !== 'open') {
      await reminders.markStatus({
        userId: user._id,
        date,
        type,
        status: instance.status === 'closed' ? 'closed' : 'skipped',
        attempts: existing?.attempts ?? 0,
        at: instant,
      });
      summary.skipped += 1;
      return;
    }

    await deliver(user, date, type, payloadForTask(date, seriesDoc.title, seriesDoc._id), existing, summary, instant);
  }

  async function runOnce(instant = now()) {
    const summary = { users: 0, due: 0, sent: 0, skipped: 0, failed: 0, gone: 0 };

    const dailyUsers = await users.listNotificationUsers();
    const dailyIds = new Set(dailyUsers.map((user) => String(user._id)));

    const reminderSeries = series ? await series.findWithReminders() : [];
    const seriesByUser = new Map();
    for (const doc of reminderSeries) {
      const key = String(doc.userId);
      const list = seriesByUser.get(key) ?? [];
      list.push(doc);
      seriesByUser.set(key, list);
    }

    const extraIds = [...seriesByUser.keys()].filter((id) => !dailyIds.has(id));
    const extraUsers =
      extraIds.length > 0 && typeof users.listByIds === 'function' ? await users.listByIds(extraIds) : [];
    const candidates = [...dailyUsers, ...extraUsers.filter((user) => user.status === 'active')];
    summary.users = candidates.length;

    for (const user of candidates) {
      const settings = normalizeNotificationSettings(user.notifications);
      const timeZone = user.timezone ?? 'UTC';
      const date = dayKey(instant, timeZone);
      const minutes = minutesInDay(instant, timeZone);

      const dailyDue = settings.enabled && minutes >= timeToMinutes(settings.summaryTime);
      const userSeries = seriesByUser.get(String(user._id)) ?? [];
      const dueSeries = userSeries.filter((doc) => {
        const at = timeToMinutes(doc.reminderTime);
        return at !== null && minutes >= at;
      });

      if (!dailyDue && dueSeries.length === 0) continue;
      summary.due += 1;

      const dailyExisting = dailyDue ? await reminders.find(user._id, date, DAILY) : null;
      const taskEntries = [];
      for (const doc of dueSeries) {
        const type = `task:${String(doc._id)}`;
        taskEntries.push({ doc, type, existing: await reminders.find(user._id, date, type) });
      }

      const needsMaterialize =
        (dailyDue && isPending(dailyExisting, maxAttempts)) ||
        taskEntries.some((entry) => isPending(entry.existing, maxAttempts));

      if (needsMaterialize && materialize) {
        try {
          await materialize(user, date);
        } catch (error) {
          logger?.error('reminder materialisation failed', { err: error, userId: String(user._id), date });
        }
      }

      if (dailyDue) await handleDaily(user, date, dailyExisting, summary, instant);
      for (const entry of taskEntries) {
        await handleTask(user, date, entry.doc, entry.existing, summary, instant);
      }
    }

    return summary;
  }

  return { runOnce, payloadFor };
}
