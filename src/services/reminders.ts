import { normalizeNotificationSettings, timeToMinutes } from '../domain/notifications.ts';
import { dayKey, minutesInDay } from '../domain/time.ts';
import type { Logger } from '../lib/logger.ts';
import type {
  DayInstanceRecord,
  PushPayload,
  PushSubscriptionRecord,
  ReminderRecord,
  SeriesRecord,
  UserRecord,
} from '../types.ts';
import type { createUsersRepo } from '../repos/users.ts';
import type { createDayInstancesRepo } from '../repos/dayInstances.ts';
import type { createSeriesRepo } from '../repos/series.ts';
import type { createPushSubscriptionsRepo } from '../repos/pushSubscriptions.ts';
import type { createRemindersRepo } from '../repos/reminders.ts';

const DAILY = 'daily';
const DEFAULT_MAX_ATTEMPTS = 5;

export interface ReminderSummary {
  users: number;
  due: number;
  sent: number;
  skipped: number;
  failed: number;
  gone: number;
}

/** What the worker needs from the sender (see `services/pushSender.ts`). */
export interface PushSenderLike {
  send(
    subscription: PushSubscriptionRecord,
    payload: PushPayload,
  ): Promise<{ delivered: boolean; gone: boolean; statusCode: number | null }>;
}

export interface ReminderServiceOptions {
  users: ReturnType<typeof createUsersRepo>;
  days: ReturnType<typeof createDayInstancesRepo>;
  subscriptions: ReturnType<typeof createPushSubscriptionsRepo>;
  reminders: ReturnType<typeof createRemindersRepo>;
  sender: PushSenderLike;
  series?: ReturnType<typeof createSeriesRepo> | null;
  materialize?: ((user: UserRecord, date: string) => Promise<void>) | null;
  now?: () => Date;
  maxAttempts?: number;
  logger?: Logger | null;
}

/** A reminder still has work to do when it was never sent or a retry is allowed. */
function isPending(existing: ReminderRecord | null, maxAttempts: number): boolean {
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
}: ReminderServiceOptions) {
  function payloadFor(date: string, openCount: number): PushPayload {
    return {
      title: 'Задачи',
      body: `Незакрытых задач: ${openCount}`,
      url: `/day/${date}`,
      tag: `daily-${date}`,
    };
  }

  function payloadForTask(date: string, title: string, seriesId: SeriesRecord['_id']): PushPayload {
    return {
      title: 'Задачи',
      body: `«${title}» — ещё не выполнено`,
      url: `/day/${date}`,
      tag: `task-${String(seriesId)}-${date}`,
    };
  }

  async function deliver(
    user: UserRecord,
    date: string,
    type: string,
    payload: PushPayload,
    existing: ReminderRecord | null,
    summary: ReminderSummary,
    instant: Date,
  ) {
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

  async function handleDaily(
    user: UserRecord,
    date: string,
    existing: ReminderRecord | null,
    summary: ReminderSummary,
    instant: Date,
  ) {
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

  async function handleTask(
    user: UserRecord,
    date: string,
    seriesDoc: SeriesRecord,
    existing: ReminderRecord | null,
    summary: ReminderSummary,
    instant: Date,
  ) {
    const type = `task:${String(seriesDoc._id)}`;
    if (existing && !isPending(existing, maxAttempts)) {
      summary.skipped += 1;
      return;
    }

    const instance: DayInstanceRecord | null = await days.findBySeriesDate(user._id, seriesDoc._id, date);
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

  async function runOnce(instant: Date = now()): Promise<ReminderSummary> {
    const summary: ReminderSummary = { users: 0, due: 0, sent: 0, skipped: 0, failed: 0, gone: 0 };

    const dailyUsers = await users.listNotificationUsers();
    const dailyIds = new Set(dailyUsers.map((user) => String(user._id)));

    const reminderSeries = series ? await series.findWithReminders() : [];
    const seriesByUser = new Map<string, SeriesRecord[]>();
    for (const doc of reminderSeries) {
      const key = String(doc.userId);
      const list = seriesByUser.get(key) ?? [];
      list.push(doc);
      seriesByUser.set(key, list);
    }

    const extraIds = [...seriesByUser.keys()].filter((id) => !dailyIds.has(id));
    const extraUsers =
      extraIds.length > 0 && typeof users.listByIds === 'function' ? await users.listByIds(extraIds) : [];
    const candidates: UserRecord[] = [...dailyUsers, ...extraUsers.filter((user) => user.status === 'active')];
    summary.users = candidates.length;

    for (const user of candidates) {
      const settings = normalizeNotificationSettings(user.notifications);
      const timeZone = user.timezone ?? 'UTC';
      const date = dayKey(instant, timeZone);
      const minutes = minutesInDay(instant, timeZone);

      // A malformed summary time degrades to "due now" (null compares as 0), as before.
      const dailyDue = settings.enabled && minutes >= (timeToMinutes(settings.summaryTime) ?? 0);
      const userSeries = seriesByUser.get(String(user._id)) ?? [];
      const dueSeries = userSeries.filter((doc) => {
        const at = timeToMinutes(doc.reminderTime);
        return at !== null && minutes >= at;
      });

      if (!dailyDue && dueSeries.length === 0) continue;
      summary.due += 1;

      const dailyExisting = dailyDue ? await reminders.find(user._id, date, DAILY) : null;
      const taskEntries: { doc: SeriesRecord; type: string; existing: ReminderRecord | null }[] = [];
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

export type ReminderService = ReturnType<typeof createReminderService>;
