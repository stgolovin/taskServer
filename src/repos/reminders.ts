import type { Collection, ObjectId } from 'mongodb';
import type { ReminderDoc, ReminderStatus } from '../types.ts';

const REMINDER_TTL_SECONDS = 45 * 24 * 60 * 60;

/**
 * Daily reminder log: one document per user/day/type. It is both the
 * de-duplication key and a retry counter; old entries expire on their own.
 */
export function createRemindersRepo(collection: Collection<ReminderDoc>) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, date: 1, type: 1 }, { unique: true });
      await collection.createIndex({ createdAt: 1 }, { expireAfterSeconds: REMINDER_TTL_SECONDS });
    },

    find(userId: ObjectId, date: string, type: string) {
      return collection.findOne({ userId, date, type });
    },

    async markStatus({
      userId,
      date,
      type,
      status,
      attempts = 0,
      sentAt = null,
      at = new Date(),
    }: {
      userId: ObjectId;
      date: string;
      type: string;
      status: ReminderStatus;
      attempts?: number;
      sentAt?: Date | null;
      at?: Date;
    }) {
      return collection.findOneAndUpdate(
        { userId, date, type },
        {
          $set: { status, attempts, sentAt, updatedAt: at },
          $setOnInsert: { createdAt: at },
        },
        { upsert: true, returnDocument: 'after' },
      );
    },
  };
}
