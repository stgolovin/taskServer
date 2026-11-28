import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import request from 'supertest';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'me_test';
process.env.LOG_LEVEL = 'error';

const { createTestServer } = await import('./helpers/server.js');

const server = await createTestServer({ dbName: 'me_test' });
const { app } = server;
const skipReason = server.skipReason;

describe('self statistics API', { skip: skipReason }, () => {
  beforeEach(() => server.reset());
  after(() => server.close());

  it('requires a session', async () => {
    const res = await request(app).get('/api/me/stats').expect(401);
    assert.equal(res.body.error.code, 'unauthorized');
  });

  it('returns the signed-in user with statistics and no secrets', async () => {
    const alice = await server.createUser('alice', { timezone: 'Asia/Saigon' });
    const agent = await server.loginAs('alice');

    const res = await agent.get('/api/me/stats').expect(200);
    const { user, stats } = res.body.data;

    assert.equal(user.id, String(alice._id));
    assert.equal(user.username, 'alice');
    assert.equal(user.timezone, 'Asia/Saigon');
    assert.equal('passwordHash' in user, false);
    assert.equal('passwordHash' in res.body.data, false);

    for (const field of [
      'totalTasks',
      'plannedToday',
      'closedToday',
      'streakDays',
      'closedDays',
      'closedPct',
      'avgPerDay',
      'weeklyPlanned',
      'weeklyClosed',
      'weeklyClosedPct',
      'weeklyStreak',
    ]) {
      assert.ok(field in stats, `missing stats.${field}`);
    }
  });

  it('ignores a foreign userId in the query', async () => {
    await server.createUser('alice');
    const bob = await server.createUser('bob');
    const agent = await server.loginAs('alice');

    const res = await agent.get(`/api/me/stats?userId=${bob._id}`).expect(200);
    assert.equal(res.body.data.user.username, 'alice');
  });

  it('works for an admin without exposing other users', async () => {
    await server.createUser('boss', { role: 'admin' });
    const agent = await server.loginAs('boss');

    const res = await agent.get('/api/me/stats').expect(200);
    assert.equal(res.body.data.user.role, 'admin');
    assert.equal(res.body.data.user.username, 'boss');
  });

  it('rejects the service key without a session', async () => {
    await request(app).get('/api/me/stats').set('x-api-key', server.config.apiKey).expect(401);
  });

  it('requires a session for the dashboard', async () => {
    await request(app).get('/api/me/dashboard').expect(401);
    await request(app).get('/api/me/dashboard').set('x-api-key', server.config.apiKey).expect(401);
  });

  it('returns 84 days and 12 weeks of activity without writing', async () => {
    const alice = await server.createUser('alice', { timezone: 'UTC' });
    const series = await server.seedSeries(alice);
    await server.seedDayInstance(alice, series._id, { date: '2026-11-22', status: 'closed' });
    await server.seedDayInstance(alice, series._id, { date: '2026-11-21', status: 'closed' });
    await server.seedWeekInstance(alice, series._id, '2026-W47', { status: 'closed' });
    const agent = await server.loginAs('alice');
    const before = await server.dayInstances.collection.countDocuments({ userId: alice._id });

    const res = await agent.get(`/api/me/dashboard?userId=000000000000000000000000`).expect(200);
    const { user, stats, activity } = res.body.data;

    assert.equal(user.username, 'alice');
    assert.equal('passwordHash' in user, false);
    assert.equal(stats.totalTasks, 1);
    assert.equal(activity.today, '2026-11-22');
    assert.equal(activity.days.length, 84);
    assert.equal(activity.days[0].date, '2026-08-31');
    assert.equal(activity.days.at(-1).date, '2026-11-22');
    assert.equal(activity.weeks.length, 12);
    assert.equal(activity.weeks.at(-1).week, '2026-W47');
    assert.equal(activity.weeks.at(-1).status, 'closed');

    const after = await server.dayInstances.collection.countDocuments({ userId: alice._id });
    assert.equal(after, before);
  });
});
