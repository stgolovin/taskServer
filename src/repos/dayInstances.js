import { asObjectId } from '../lib/objectId.js';

/** Concrete day instances, materialised lazily from series. */
export function createDayInstancesRepo(collection) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, seriesId: 1, date: 1 }, { unique: true });
      await collection.createIndex({ userId: 1, date: 1, status: 1 });
      await collection.createIndex({ userId: 1, status: 1, date: 1 });
    },

    async upsertMany(docs) {
      if (docs.length === 0) return;

      const operations = docs.map((doc) => ({
        updateOne: {
          filter: { userId: doc.userId, seriesId: doc.seriesId, date: doc.date },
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

    findByDay(userId, date) {
      return collection
        .find({ userId, date, status: { $ne: 'deleted' } })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();
    },

    /** Open tasks for one local day — the reminder worker's only read. */
    countOpen(userId, date) {
      return collection.countDocuments({ userId, date, status: 'open' });
    },

    findById(id) {
      const _id = asObjectId(id);
      return _id ? collection.findOne({ _id }) : null;
    },

    findBySeriesDate(userId, seriesId, date) {
      return collection.findOne({ userId, seriesId, date });
    },

    async insert(doc) {
      const { insertedId } = await collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    async deleteById(id) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.deleteOne({ _id });
    },

    /**
     * Atomic progress change: a single pipeline update, so two parallel +1
     * can never lose an increment. Returns null when the guard filter misses.
     */
    async adjustProgress({ id, userId, delta, now }) {
      const _id = asObjectId(id);
      if (!_id) return null;

      const guard = delta > 0 ? { status: 'open' } : { progress: { $gt: 0 } };

      return collection.findOneAndUpdate(
        { _id, userId, ...guard },
        [
          {
            $set: {
              progress: { $max: [0, { $min: ['$targetCount', { $add: ['$progress', delta] }] }] },
              updatedAt: now,
            },
          },
          {
            $set: {
              status: { $cond: [{ $gte: ['$progress', '$targetCount'] }, 'closed', 'open'] },
              closedAt: {
                $cond: [{ $gte: ['$progress', '$targetCount'] }, { $ifNull: ['$closedAt', now] }, null],
              },
            },
          },
        ],
        { returnDocument: 'after' },
      );
    },

    async updateById(id, set) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: 'after' });
    },

    /**
     * Series edits apply to open instances from `fromDate` on: the current and
     * future days evolve with the series, closed/past snapshots stay untouched.
     */
    updateOpenFrom(userId, seriesId, fromDate, { title, targetCount, at = new Date() }) {
      return collection.updateMany({ userId, seriesId, date: { $gte: fromDate }, status: 'open' }, [
        { $set: { title, targetCount, progress: { $min: ['$progress', targetCount] }, updatedAt: at } },
        {
          $set: {
            status: { $cond: [{ $gte: ['$progress', '$targetCount'] }, 'closed', 'open'] },
            closedAt: {
              $cond: [{ $gte: ['$progress', '$targetCount'] }, { $ifNull: ['$closedAt', at] }, null],
            },
          },
        },
      ]);
    },

    async markDeleted(id, userId, at = new Date()) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate(
        { _id, userId, status: { $ne: 'deleted' } },
        { $set: { status: 'deleted', deletedAt: at, updatedAt: at } },
        { returnDocument: 'after' },
      );
    },

    async deleteOpenFrom(userId, seriesId, fromDate) {
      await collection.deleteMany({ userId, seriesId, date: { $gte: fromDate }, status: 'open' });
    },

    async deleteFrom(userId, seriesId, fromDate) {
      await collection.deleteMany({ userId, seriesId, date: { $gte: fromDate } });
    },

    /** Tombstones are only needed while a series can still materialise days. */
    async purgeDeleted(userId, seriesId) {
      await collection.deleteMany({ userId, seriesId, status: 'deleted' });
    },

    countClosed(userId) {
      return collection.countDocuments({ userId, status: 'closed' });
    },

    summariesForUsers(userIds, from, to) {
      return collection
        .aggregate([
          { $match: { userId: { $in: userIds }, date: { $gte: from, $lte: to }, status: { $ne: 'deleted' } } },
          {
            $group: {
              _id: { userId: '$userId', date: '$date' },
              total: { $sum: 1 },
              closedCount: { $sum: { $cond: [{ $eq: ['$status', 'closed'] }, 1, 0] } },
              skipped: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
            },
          },
        ])
        .toArray();
    },

    countClosedForUsers(userIds) {
      return collection
        .aggregate([
          { $match: { userId: { $in: userIds }, status: 'closed' } },
          { $group: { _id: '$userId', count: { $sum: 1 } } },
        ])
        .toArray();
    },

    summaries(userId, from, to) {
      return collection
        .aggregate([
          { $match: { userId, date: { $gte: from, $lte: to }, status: { $ne: 'deleted' } } },
          {
            $group: {
              _id: '$date',
              total: { $sum: 1 },
              closedCount: { $sum: { $cond: [{ $eq: ['$status', 'closed'] }, 1, 0] } },
              skipped: { $sum: { $cond: [{ $eq: ['$status', 'skipped'] }, 1, 0] } },
            },
          },
        ])
        .toArray();
    },

    /** Per-series occurrence rows for read-only statistics (streaks, rates). */
    findSeriesHistory(userId, from, to) {
      return collection
        .find({ userId, date: { $gte: from, $lte: to }, status: { $ne: 'deleted' } })
        .project({ _id: 0, seriesId: 1, date: 1, status: 1 })
        .sort({ date: 1 })
        .toArray();
    },
  };
}
