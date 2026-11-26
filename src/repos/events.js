/** Append-only journal of task state transitions (stats now, audit later). */
export function createEventsRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, at: -1 });
      await collection.createIndex({ instanceId: 1, at: -1 });
      await collection.createIndex({ userId: 1, date: 1 });
      // Audit journal retention: Mongo TTL removes old events in the background.
      await collection.createIndex({ at: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });
    },

    async record(event) {
      await collection.insertOne({ ...event, at: event.at ?? new Date() });
    },
  };
}
