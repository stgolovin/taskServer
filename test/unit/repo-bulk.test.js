import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDayInstancesRepo } from '../../src/repos/dayInstances.ts';
import { createWeekInstancesRepo } from '../../src/repos/weekInstances.ts';

function collectionWithBulkWrite(error) {
  return {
    bulkWrite: async () => {
      throw error;
    },
  };
}

const doc = { userId: 'u1', seriesId: 's1', date: '2026-11-22', week: '2026-W47' };

describe('bulk upsert error handling', () => {
  for (const [name, createRepo] of [
    ['day instances', createDayInstancesRepo],
    ['week instances', createWeekInstancesRepo],
  ]) {
    it(`${name}: ignores duplicate-key races`, async () => {
      const repo = createRepo(collectionWithBulkWrite({ code: 11000 }));
      await assert.doesNotReject(repo.upsertMany([doc]));
    });

    it(`${name}: ignores duplicate writeErrors`, async () => {
      const repo = createRepo(collectionWithBulkWrite({ writeErrors: [{ code: 11000 }] }));
      await assert.doesNotReject(repo.upsertMany([doc]));
    });

    it(`${name}: rethrows non-duplicate failures`, async () => {
      const repo = createRepo(collectionWithBulkWrite(new Error('disk full')));
      await assert.rejects(repo.upsertMany([doc]), /disk full/);
    });
  }

  it('returns null for invalid ids', async () => {
    const repo = createDayInstancesRepo({ findOneAndUpdate: async () => null });
    assert.equal(await repo.markDeleted('not-an-id', 'u1'), null);
    assert.equal(await repo.findById('not-an-id'), null);
  });
});
