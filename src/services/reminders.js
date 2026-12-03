import { normalizeNotificationSettings, timeToMinutes } from '../domain/notifications.js';
import { dayKey, minutesInDay } from '../domain/time.js';

const DAILY = 'daily';
const DEFAULT_MAX_ATTEMPTS = 5;

/**
 * One pass over users with notifications enabled: find those whose local
 * summary time has come, send one neutral summary of open tasks, and record
 * the result so the same local day is never reminded twice (unless a
 * transient delivery failure is still retryable).
 */
export function createReminderService({
  users,
  days,
  subscriptions,
  reminders,
  sender,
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

  async function deliver(user, date, openCount, existing, summary, instant) {
    const devices = await subscriptions.listForUser(user._id);
    if (devices.length === 0) {
      await reminders.markStatus({
        userId: user._id,
        date,
        type: DAILY,
        status: 'no_subscriptions',
        attempts: existing?.attempts ?? 0,
        at: instant,
      });
      summary.skipped += 1;
      return;
    }

    const payload = payloadFor(date, openCount);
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
          statusCode: result.statusCode,
        });
      }
    }

    const attempts = (existing?.attempts ?? 0) + 1;
    const status = delivered > 0 ? 'sent' : 'failed';
    await reminders.markStatus({
      userId: user._id,
      date,
      type: DAILY,
      status,
      attempts,
      sentAt: delivered > 0 ? instant : null,
      at: instant,
    });

    if (delivered > 0) summary.sent += 1;
    else summary.failed += 1;
  }

  async function runOnce(instant = now()) {
    const summary = { users: 0, due: 0, sent: 0, skipped: 0, failed: 0, gone: 0 };
    const candidates = await users.listNotificationUsers();
    summary.users = candidates.length;

    for (const user of candidates) {
      const settings = normalizeNotificationSettings(user.notifications);
      const timeZone = user.timezone ?? 'UTC';
      const date = dayKey(instant, timeZone);

      if (minutesInDay(instant, timeZone) < timeToMinutes(settings.summaryTime)) continue;
      summary.due += 1;

      const existing = await reminders.find(user._id, date, DAILY);
      const retryable = existing?.status === 'failed' && (existing.attempts ?? 0) < maxAttempts;
      if (existing && !retryable) {
        summary.skipped += 1;
        continue;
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
        continue;
      }

      await deliver(user, date, openCount, existing, summary, instant);
    }

    return summary;
  }

  return { runOnce, payloadFor };
}
