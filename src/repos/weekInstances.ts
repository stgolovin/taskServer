import type { AnyBulkWriteOperation, Collection, ObjectId, UpdateFilter } from 'mongodb';
import type { WeekInstanceDoc } from '../types.ts';
import { asObjectId } from '../lib/objectId.ts';
import { isDuplicateKeyError } from '../lib/mongo.ts';

/** Weekly goals ("раз в неделю, гибко") — separate from day instances. */
export function createWeekInstancesRepo(collection: Collection<WeekInstanceDoc>) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, seriesId: 1, week: 1 }, { unique: true });
      await collection.createIndex({ userId: 1, week: 1 });
    },

    async upsertMany(docs: WeekInstanceDoc[]) {
      if (docs.length === 0) return;

      const operations: AnyBulkWriteOperation<WeekInstanceDoc>[] = docs.map((doc) => ({
        updateOne: {
          filter: { userId: doc.userId, seriesId: doc.seriesId, week: doc.week },
          update: { $setOnInsert: doc },
          upsert: true,
        },
      }));

      try {
        await collection.bulkWrite(operations, { ordered: false });
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    },

    findRangeForUsers(userIds: ObjectId[], fromWeek: string, toWeek: string) {
      return collection
        .find({ userId: { $in: userIds }, week: { $gte: fromWeek, $lte: toWeek } })
        .sort({ week: 1, createdAt: 1 })
        .toArray();
    },

    findByWeek(userId: ObjectId, week: string) {
      return collection.find({ userId, week }).sort({ createdAt: 1, _id: 1 }).toArray();
    },

    async findById(id: ObjectId | string) {
      const _id = asObjectId(id);
      return _id ? collection.findOne({ _id }) : null;
    },

    async updateById(id: ObjectId | string, set: UpdateFilter<WeekInstanceDoc>) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: 'after' });
    },

    async deleteOpenFrom(userId: ObjectId, seriesId: ObjectId, fromWeek: string) {
      await collection.deleteMany({ userId, seriesId, week: { $gte: fromWeek }, status: 'open' });
    },
  };
}
