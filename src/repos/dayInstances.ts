import type { AnyBulkWriteOperation, Collection, Filter, ObjectId, UpdateFilter } from 'mongodb';
import type { DayInstanceDoc } from '../types.ts';
import { asObjectId } from '../lib/objectId.ts';
import { isDuplicateKeyError } from '../lib/mongo.ts';

/** One day of one user in the range summary. */
export interface DaySummaryRow {
  _id: string;
  total: number;
  closedCount: number;
  skipped: number;
}

/** One day of one user, grouped for the admin/user batch view. */
export interface UserDaySummaryRow {
  _id: { userId: ObjectId; date: string };
  total: number;
  closedCount: number;
  skipped: number;
}

export interface UserCountRow {
  _id: ObjectId;
  count: number;
}

/** Concrete day instances, materialised lazily from series. */
export function createDayInstancesRepo(collection: Collection<DayInstanceDoc>) {
  return {
    collection,

    async ensureIndexes() {
      await collection.createIndex({ userId: 1, seriesId: 1, date: 1 }, { unique: true });
      await collection.createIndex({ userId: 1, date: 1, status: 1 });
      await collection.createIndex({ userId: 1, status: 1, date: 1 });
    },

    async upsertMany(docs: DayInstanceDoc[]) {
      if (docs.length === 0) return;

      const operations: AnyBulkWriteOperation<DayInstanceDoc>[] = docs.map((doc) => ({
        updateOne: {
          filter: { userId: doc.userId, seriesId: doc.seriesId, date: doc.date },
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

    findByDay(userId: ObjectId, date: string) {
      return collection
        .find({ userId, date, status: { $ne: 'deleted' } })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();
    },

    /** Open tasks for one local day — the reminder worker's only read. */
    countOpen(userId: ObjectId, date: string) {
      return collection.countDocuments({ userId, date, status: 'open' });
    },

    async findById(id: ObjectId | string) {
      const _id = asObjectId(id);
      return _id ? collection.findOne({ _id }) : null;
    },

    findBySeriesDate(userId: ObjectId, seriesId: ObjectId, date: string) {
      return collection.findOne({ userId, seriesId, date });
    },

    async insert(doc: DayInstanceDoc) {
      const { insertedId } = await collection.insertOne(doc);
      return { ...doc, _id: insertedId };
    },

    async deleteById(id: ObjectId | string) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.deleteOne({ _id });
    },

    /**
     * Atomic progress change: a single pipeline update, so two parallel +1
     * can never lose an increment. Returns null when the guard filter misses.
     */
    async adjustProgress({
      id,
      userId,
      delta,
      now,
    }: {
      id: ObjectId | string;
      userId: ObjectId;
      delta: number;
      now: Date;
    }) {
      const _id = asObjectId(id);
      if (!_id) return null;

      const guard: Filter<DayInstanceDoc> = delta > 0 ? { status: 'open' } : { progress: { $gt: 0 } };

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

    async updateById(id: ObjectId | string, set: UpdateFilter<DayInstanceDoc>) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: 'after' });
    },

    /**
     * Series edits apply to open instances from `fromDate` on: the current and
     * future days evolve with the series, closed/past snapshots stay untouched.
     */
    updateOpenFrom(
      userId: ObjectId,
      seriesId: ObjectId,
      fromDate: string,
      { title, targetCount, at = new Date() }: { title: string; targetCount: number; at?: Date },
    ) {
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

    async markDeleted(id: ObjectId | string, userId: ObjectId, at = new Date()) {
      const _id = asObjectId(id);
      if (!_id) return null;
      return collection.findOneAndUpdate(
        { _id, userId, status: { $ne: 'deleted' } },
        { $set: { status: 'deleted', deletedAt: at, updatedAt: at } },
        { returnDocument: 'after' },
      );
    },

    async deleteOpenFrom(userId: ObjectId, seriesId: ObjectId, fromDate: string) {
      await collection.deleteMany({ userId, seriesId, date: { $gte: fromDate }, status: 'open' });
    },

    async deleteFrom(userId: ObjectId, seriesId: ObjectId, fromDate: string) {
      await collection.deleteMany({ userId, seriesId, date: { $gte: fromDate } });
    },

    /** Tombstones are only needed while a series can still materialise days. */
    async purgeDeleted(userId: ObjectId, seriesId: ObjectId) {
      await collection.deleteMany({ userId, seriesId, status: 'deleted' });
    },

    countClosed(userId: ObjectId) {
      return collection.countDocuments({ userId, status: 'closed' });
    },

    summariesForUsers(userIds: ObjectId[], from: string, to: string) {
      return collection
        .aggregate<UserDaySummaryRow>([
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

    countClosedForUsers(userIds: ObjectId[]) {
      return collection
        .aggregate<UserCountRow>([
          { $match: { userId: { $in: userIds }, status: 'closed' } },
          { $group: { _id: '$userId', count: { $sum: 1 } } },
        ])
        .toArray();
    },

    summaries(userId: ObjectId, from: string, to: string) {
      return collection
        .aggregate<DaySummaryRow>([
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
    findSeriesHistory(userId: ObjectId, from: string, to: string) {
      return collection
        .find({ userId, date: { $gte: from, $lte: to }, status: { $ne: 'deleted' } })
        .project<Pick<DayInstanceDoc, 'seriesId' | 'date' | 'status'>>({ _id: 0, seriesId: 1, date: 1, status: 1 })
        .sort({ date: 1 })
        .toArray();
    },
  };
}
