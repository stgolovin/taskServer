import { asObjectId } from '../lib/objectId.js';

/** Weekly goals ("раз в неделю, гибко") — separate from day instances. */
export function createWeekInstancesRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, seriesId: 1, week: 1 }, { unique: true });
      await collection.createIndex({ userId: 1, week: 1 });
    },

    async upsertMany(docs) {
      if (docs.length === 0) return;

      const operations = docs.map((doc) => ({
        updateOne: {
          filter: { userId: doc.userId, seriesId: doc.seriesId, week: doc.week },
          update: { $setOnInsert: doc },
          upsert: true,
        },
      }));

      try {
        await collection.bulkWrite(operations, { ordered: false });
      } catch (error) {
        const writeErrors = error?.writeErrors ?? [];
        const onlyDuplicates =
          error?.code === 11000 || (writeErrors.length > 0 && writeErrors.every((item) => item.code === 11000));
        if (!onlyDuplicates) throw error;
      }
    },

    findRangeForUsers(userIds, fromWeek, toWeek) {
      return collection
        .find({ userId: { $in: userIds }, week: { $gte: fromWeek, $lte: toWeek } })
        .sort({ week: 1, createdAt: 1 })
        .toArray();
    },

    findByWeek(userId, week) {
      return collection.find({ userId, week }).sort({ createdAt: 1, _id: 1 }).toArray();
    },

    findById(id) {
      const _id = asObjectId(id);
      return _id ? collection.findOne({ _id }) : null;
    },

    async updateById(id, set) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: 'after' });
    },

    async deleteOpenFrom(userId, seriesId, fromWeek) {
      await collection.deleteMany({ userId, seriesId, week: { $gte: fromWeek }, status: 'open' });
    },
  };
}
