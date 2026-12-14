import type { Collection, ObjectId, UpdateFilter } from 'mongodb';
import type { SeriesDoc, SeriesRecord } from '../types.ts';
import { asObjectId } from '../lib/objectId.ts';

/** Task series (recurrence rules). */
export function createSeriesRepo(collection: Collection<SeriesDoc>) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, status: 1 });
      await collection.createIndex({ userId: 1, 'recurrence.startDate': 1 });
      await collection.createIndex({ userId: 1, createdAt: -1 });
      await collection.createIndex({ status: 1, reminderTime: 1 });
    },

    async insert(doc: SeriesDoc) {
      const { insertedId } = await collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    findByIds(ids: string[]) {
      if (!ids || ids.length === 0) return Promise.resolve([]);
      const objectIds = ids.map(asObjectId).filter((id): id is ObjectId => id !== null);
      if (objectIds.length === 0) return Promise.resolve([]);
      return collection.find({ _id: { $in: objectIds } }).toArray();
    },

    async findById(id: ObjectId | string) {
      const _id = asObjectId(id);
      return _id ? collection.findOne({ _id }) : null;
    },

    listForUser(userId: ObjectId) {
      return collection.find({ userId }).sort({ createdAt: -1, _id: -1 }).toArray();
    },

    countActiveForUsers(userIds: ObjectId[]) {
      return collection
        .aggregate<{ _id: ObjectId; count: number }>([
          { $match: { userId: { $in: userIds }, status: 'active' } },
          { $group: { _id: '$userId', count: { $sum: 1 } } },
        ])
        .toArray();
    },

    activeForUser(userId: ObjectId) {
      return collection.find({ userId, status: 'active' }).toArray();
    },

    /** Active series with a per-task reminder time — the worker's candidate list. */
    findWithReminders() {
      return collection.find({ status: 'active', reminderTime: { $ne: null } }).toArray();
    },

    async update(id: ObjectId | string, set: UpdateFilter<SeriesDoc>) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: 'after' });
    },

    async stop(id: ObjectId | string, stoppedOn: string, at = new Date()): Promise<SeriesRecord | null> {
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
