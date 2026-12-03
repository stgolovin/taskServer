const REMINDER_TTL_SECONDS = 45 * 24 * 60 * 60;

/**
 * Daily reminder log: one document per user/day/type. It is both the
 * de-duplication key and a retry counter; old entries expire on their own.
 */
export function createRemindersRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, date: 1, type: 1 }, { unique: true });
      await collection.createIndex({ createdAt: 1 }, { expireAfterSeconds: REMINDER_TTL_SECONDS });
    },

    find(userId, date, type) {
      return collection.findOne({ userId, date, type });
    },

    async markStatus({ userId, date, type, status, attempts = 0, sentAt = null, at = new Date() }) {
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
