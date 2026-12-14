import type { Db } from 'mongodb';

export const WIPE_COLLECTIONS = [
  'task_events',
  'task_series',
  'day_instances',
  'week_instances',
  'push_subscriptions',
  'push_reminders',
  'sessions',
  'users',
];

/**
 * Counts (and optionally deletes) user data. Dry-run by default:
 * deleting an entire deployment's data must be an explicit act.
 */
export async function wipeDatabase(db: Db, { apply = false }: { apply?: boolean } = {}) {
  const before: Record<string, number> = {};
  for (const name of WIPE_COLLECTIONS) {
    before[name] = await db.collection(name).countDocuments();
  }

  if (apply) {
    for (const name of WIPE_COLLECTIONS) {
      await db.collection(name).deleteMany({});
    }
  }

  return { applied: Boolean(apply), collections: before };
}
