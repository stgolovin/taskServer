import { asObjectId } from '../lib/objectId.js';

/** Task series (recurrence rules). */
export function createSeriesRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, status: 1 });
      await collection.createIndex({ userId: 1, 'recurrence.startDate': 1 });
      await collection.createIndex({ userId: 1, createdAt: -1 });
      await collection.createIndex({ status: 1, reminderTime: 1 });
    },

    async insert(doc) {
      const { insertedId } = await collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    findByIds(ids) {
      if (!ids || ids.length === 0) return Promise.resolve([]);
      const objectIds = ids.map(asObjectId).filter(Boolean);
      if (objectIds.length === 0) return Promise.resolve([]);
      return collection.find({ _id: { $in: objectIds } }).toArray();
    },

    findById(id) {
      const _id = asObjectId(id);
      return _id ? collection.findOne({ _id }) : null;
    },

    listForUser(userId) {
      return collection.find({ userId }).sort({ createdAt: -1, _id: -1 }).toArray();
    },

    countActiveForUsers(userIds) {
      return collection
        .aggregate([
          { $match: { userId: { $in: userIds }, status: 'active' } },
          { $group: { _id: '$userId', count: { $sum: 1 } } },
        ])
        .toArray();
    },

    activeForUser(userId) {
      return collection.find({ userId, status: 'active' }).toArray();
    },

    /** Active series with a per-task reminder time — the worker's candidate list. */
    findWithReminders() {
      return collection.find({ status: 'active', reminderTime: { $ne: null } }).toArray();
    },

    async update(id, set) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: 'after' });
    },

    async stop(id, stoppedOn, at = new Date()) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate(
        { _id },
        { $set: { status: 'stopped', stoppedOn, updatedAt: at } },
        { returnDocument: 'after' },
      );
    },
  };
}
