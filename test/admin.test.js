import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import request from 'supertest';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'admin_test';
process.env.LOG_LEVEL = 'error';

const { ObjectId } = await import('mongodb');
const { createTestServer } = await import('./helpers/server.js');

const server = await createTestServer({ dbName: 'admin_test' });
const { app, clock, sessionsRepo, seriesRepo, dayInstances, weekInstances, config } = server;
const skipReason = server.skipReason;
let now = clock.now();

const svc = (method, path) => request(app)[method](path).set('x-api-key', config.apiKey);
const insertUser = (username, options = {}) => server.createUser(username, { timezone: 'UTC', ...options });
const login = (username) => server.loginAs(username);

describe('admin API', { skip: skipReason }, () => {
  let admin;
  let adminAgent;

  beforeEach(async () => {
    await server.reset();
    now = clock.now();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'boss', password: 'correct horse' })
      .expect(201);
    admin = res.body.data.user;
    adminAgent = await login('boss');
  });

  it('requires credentials and an admin role', async () => {
    await request(app).get('/api/admin/users').expect(401);

    await insertUser('regular');
    const regularAgent = await login('regular');
    const forbidden = await regularAgent.get('/api/admin/users').expect(403);
    assert.equal(forbidden.body.error.code, 'forbidden');

    await adminAgent.get('/api/admin/users').expect(200);
    await svc('get', '/api/admin/users').expect(200);
  });

  it('lists users with statistics and pagination', async () => {
    await insertUser('alice');
    await insertUser('bob');

    const res = await adminAgent.get('/api/admin/users?limit=2&offset=0').expect(200);

    assert.equal(res.body.data.length, 2);
    assert.equal(res.body.pagination.total, 3);
    const view = res.body.data[0];
    for (const field of ['id', 'username', 'role', 'status', 'createdAt', 'lastLoginAt', 'timezone', 'stats']) {
      assert.ok(field in view, `missing field ${field}`);
    }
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
      assert.ok(field in view.stats, `missing stats.${field}`);
    }
    assert.equal(JSON.stringify(res.body).includes('passwordHash'), false);
  });

  it('computes closed days, streak and average per day', async () => {
    const alice = await insertUser('alice', { createdAt: new Date('2026-11-12T12:00:00.000Z') });

    const seriesDocs = [1, 2].map((index) => ({
      userId: alice._id,
      title: `series ${index}`,
      targetCount: 1,
      recurrence: {
        type: 'daily',
        startDate: '2026-11-01',
        weekday: null,
        intervalDays: null,
        endDate: null,
        maxOccurrences: null,
      },
      status: 'active',
      stoppedOn: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const inserted = await seriesRepo.collection.insertMany(seriesDocs);
    const seriesIds = Object.values(inserted.insertedIds);

    const instance = (date, status, seriesIndex = 0) => ({
      userId: alice._id,
      seriesId: seriesIds[seriesIndex % seriesIds.length],
      date,
      title: 'x',
      targetCount: 1,
      progress: status === 'closed' ? 1 : 0,
      status,
      closedAt: status === 'closed' ? now : null,
      createdAt: now,
      updatedAt: now,
    });

    await dayInstances.collection.insertMany([
      instance('2026-11-22', 'closed', 0),
      instance('2026-11-22', 'closed', 1),
      instance('2026-11-21', 'closed', 0),
      instance('2026-11-20', 'closed', 0),
      instance('2026-11-19', 'open'),
      instance('2026-11-17', 'closed', 1),
    ]);

    const res = await adminAgent.get('/api/admin/users').expect(200);
    const view = res.body.data.find((user) => user.username === 'alice');

    assert.deepEqual(view.stats, {
      totalTasks: 2,
      plannedToday: 2,
      closedToday: 2,
      streakDays: 3,
      closedDays: 4,
      closedPct: 80,
      avgPerDay: 0.5,
      weeklyPlanned: 0,
      weeklyClosed: 0,
      weeklyClosedPct: 0,
      weeklyStreak: 0,
    });
  });

  it('reports weekly goal statistics', async () => {
    const alice = await insertUser('alice');
    const makeSeries = () =>
      seriesRepo.collection.insertOne({
        userId: alice._id,
        title: 'weekly',
        targetCount: 1,
        recurrence: {
          type: 'weekly_flexible',
          startDate: '2026-10-01',
          weekday: null,
          intervalDays: null,
          endDate: null,
          maxOccurrences: null,
        },
        status: 'stopped',
        stoppedOn: null,
        createdAt: now,
        updatedAt: now,
      });
    const a = (await makeSeries()).insertedId;
    const b = (await makeSeries()).insertedId;

    await weekInstances.collection.insertMany([
      {
        userId: alice._id,
        seriesId: a,
        week: '2026-W44',
        title: 'w44a',
        status: 'closed',
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: alice._id,
        seriesId: b,
        week: '2026-W44',
        title: 'w44b',
        status: 'closed',
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: alice._id,
        seriesId: a,
        week: '2026-W45',
        title: 'w45',
        status: 'closed',
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: alice._id,
        seriesId: a,
        week: '2026-W46',
        title: 'w46',
        status: 'closed',
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: alice._id,
        seriesId: a,
        week: '2026-W47',
        title: 'w47a',
        status: 'closed',
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: alice._id,
        seriesId: b,
        week: '2026-W47',
        title: 'w47b',
        status: 'open',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const res = await adminAgent.get(`/api/admin/users/${alice._id}`).expect(200);
    assert.equal(res.body.data.stats.weeklyPlanned, 2);
    assert.equal(res.body.data.stats.weeklyClosed, 1);
    assert.equal(res.body.data.stats.weeklyClosedPct, 75);
    assert.equal(res.body.data.stats.weeklyStreak, 3);
  });

  it('does not materialise weekly goals while listing users', async () => {
    const alice = await insertUser('alice');
    await seriesRepo.collection.insertOne({
      userId: alice._id,
      title: 'weekly',
      targetCount: 1,
      recurrence: { type: 'weekly_flexible', startDate: '2026-11-01' },
      status: 'active',
      stoppedOn: null,
      createdAt: now,
      updatedAt: now,
    });

    const res = await adminAgent.get('/api/admin/users').expect(200);
    const view = res.body.data.find((user) => user.username === 'alice');
    assert.equal(view.stats.weeklyPlanned, 0);
    assert.equal(await weekInstances.collection.countDocuments({ userId: alice._id }), 0);
  });

  it('validates pagination', async () => {
    await adminAgent.get('/api/admin/users?limit=0').expect(400);
    await adminAgent.get('/api/admin/users?limit=101').expect(400);
    await adminAgent.get('/api/admin/users?offset=-1').expect(400);
  });

  it('returns a user profile with statistics', async () => {
    const alice = await insertUser('alice');
    await seriesRepo.collection.insertMany([
      {
        userId: alice._id,
        title: 'series a',
        targetCount: 1,
        recurrence: { type: 'daily', startDate: '2026-11-01' },
        status: 'active',
        stoppedOn: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: alice._id,
        title: 'series b',
        targetCount: 1,
        recurrence: { type: 'daily', startDate: '2026-11-01' },
        status: 'active',
        stoppedOn: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const profile = await adminAgent.get(`/api/admin/users/${alice._id}`).expect(200);
    assert.equal(profile.body.data.username, 'alice');
    assert.equal(profile.body.data.stats.totalTasks, 2);
    assert.equal(profile.body.data.stats.closedToday, 0);

    await adminAgent.get(`/api/admin/users/${new ObjectId()}`).expect(404);
    await adminAgent.get('/api/admin/users/not-an-id').expect(400);
  });

  it('exposes read-only days to the admin only', async () => {
    const alice = await insertUser('alice');
    await seriesRepo.collection.insertOne({
      userId: alice._id,
      title: 'daily',
      targetCount: 1,
      recurrence: { type: 'daily', startDate: '2026-11-01' },
      status: 'active',
      stoppedOn: null,
      createdAt: now,
      updatedAt: now,
    });

    const day = await adminAgent.get(`/api/admin/users/${alice._id}/days/2026-11-22`).expect(200);
    assert.equal(day.body.data.date, '2026-11-22');
    assert.equal(day.body.data.tasks.length, 1);
    assert.equal(day.body.data.editable, false);

    await insertUser('regular');
    const regularAgent = await login('regular');
    await regularAgent.get(`/api/admin/users/${alice._id}/days/2026-11-22`).expect(403);
  });

  it('creates a regular user, reporting duplicates and weak passwords', async () => {
    const created = await adminAgent
      .post('/api/admin/users')
      .send({ username: 'carol', password: 'correct horse', timezone: 'Asia/Saigon' })
      .expect(201);

    assert.equal(created.body.data.user.role, 'user');
    assert.equal(created.body.data.user.username, 'carol');
    assert.equal(created.body.data.user.timezone, 'Asia/Saigon');

    const duplicate = await adminAgent
      .post('/api/admin/users')
      .send({ username: 'CAROL', password: 'correct horse' })
      .expect(409);
    assert.equal(duplicate.body.error.code, 'username_taken');

    await adminAgent.post('/api/admin/users').send({ username: 'dave', password: 'short' }).expect(400);
  });

  it('disables a user, revoking sessions, and can enable them again', async () => {
    const alice = await insertUser('alice');
    const aliceAgent = await login('alice');
    await aliceAgent.get('/api/days/2026-11-22').expect(200);

    const disabled = await adminAgent.patch(`/api/admin/users/${alice._id}`).send({ status: 'disabled' }).expect(200);
    assert.equal(disabled.body.data.status, 'disabled');

    assert.equal(await sessionsRepo.collection.countDocuments({ userId: alice._id }), 0);
    await aliceAgent.get('/api/days/2026-11-22').expect(401);

    const loginAttempt = await request(app)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(403);
    assert.equal(loginAttempt.body.error.code, 'account_disabled');

    const enabled = await adminAgent.patch(`/api/admin/users/${alice._id}`).send({ status: 'active' }).expect(200);
    assert.equal(enabled.body.data.status, 'active');

    await request(app).post('/api/auth/login').send({ username: 'alice', password: 'correct horse' }).expect(200);
  });

  it('refuses to let an admin disable themselves', async () => {
    const res = await adminAgent.patch(`/api/admin/users/${admin.id}`).send({ status: 'disabled' }).expect(400);

    assert.equal(res.body.error.code, 'cannot_disable_self');
  });

  it('validates the status value and unknown users', async () => {
    const alice = await insertUser('alice');

    await adminAgent.patch(`/api/admin/users/${alice._id}`).send({ status: 'paused' }).expect(400);
    await adminAgent.patch(`/api/admin/users/${new ObjectId()}`).send({ status: 'disabled' }).expect(404);
  });

  it('lets the service key manage users too', async () => {
    const alice = await insertUser('alice');

    await svc('patch', `/api/admin/users/${alice._id}`).send({ status: 'disabled' }).expect(200);
    await svc('post', '/api/admin/users').send({ username: 'svc-created', password: 'correct horse' }).expect(201);
  });
});

describe('admin day access and invariants', { skip: skipReason }, () => {
  let admin;
  let adminAgent;

  beforeEach(async () => {
    await server.reset();
    now = clock.now();

    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'boss', password: 'correct horse' })
      .expect(201);
    admin = res.body.data.user;
    adminAgent = await login('boss');
  });

  it('never lets the service key disable the only admin', async () => {
    const res = await svc('patch', `/api/admin/users/${admin.id}`).send({ status: 'disabled' }).expect(400);
    assert.equal(res.body.error.code, 'cannot_disable_admin');

    const still = await request(app)
      .post('/api/auth/login')
      .send({ username: 'boss', password: 'correct horse' })
      .expect(200);
    assert.equal(still.body.data.user.role, 'admin');
  });

  it('serves read-only day ranges and weeks to the admin', async () => {
    const alice = await insertUser('alice');
    await seriesRepo.collection.insertOne({
      userId: alice._id,
      title: 'daily',
      targetCount: 1,
      recurrence: { type: 'daily', startDate: '2026-11-01' },
      status: 'active',
      stoppedOn: null,
      createdAt: now,
      updatedAt: now,
    });

    const range = await adminAgent.get(`/api/admin/users/${alice._id}/days?from=2026-11-20&to=2026-11-22`).expect(200);
    assert.equal(range.body.data.length, 3);
    assert.equal(range.body.data[0].total, 1);

    const week = await adminAgent.get(`/api/admin/users/${alice._id}/weeks/2026-W47`).expect(200);
    assert.equal(week.body.data.week, '2026-W47');

    const invalid = await adminAgent
      .get(`/api/admin/users/${alice._id}/days?from=2026-02-30&to=2026-03-01`)
      .expect(400);
    assert.equal(invalid.body.error.code, 'invalid_date');

    await insertUser('regular');
    const regularAgent = await login('regular');
    await regularAgent.get(`/api/admin/users/${alice._id}/days?from=2026-11-20&to=2026-11-22`).expect(403);
    await regularAgent.get(`/api/admin/users/${alice._id}/weeks/2026-W47`).expect(403);

    const asService = await svc('get', `/api/admin/users/${alice._id}/days?from=2026-11-20&to=2026-11-22`).expect(200);
    assert.equal(asService.body.data.length, 3);
  });
});

after(() => server.close());
