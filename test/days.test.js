import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import request from 'supertest';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'days_test';
process.env.LOG_LEVEL = 'error';

const { ObjectId } = await import('mongodb');
const { createTestServer } = await import('./helpers/server.js');

const server = await createTestServer({ dbName: 'days_test' });
const { app, clock, events, seriesRepo, dayInstances, config } = server;
const skipReason = server.skipReason;

const svc = (method, path) => request(app)[method](path).set('x-api-key', config.apiKey);
const createUser = (username, options) => server.createUser(username, options);
const login = (username) => server.loginAs(username);

const insertSeries = (user, overrides = {}) =>
  server.seedSeries(user, {
    title: 'зарядка',
    recurrence: { type: 'daily', startDate: '2026-11-20' },
    ...overrides,
  });

const insertWeekInstance = async (user, seriesId, week, status = 'open') =>
  (await server.seedWeekInstance(user, seriesId, week, { status }))._id;

describe('days API', { skip: skipReason }, () => {
  beforeEach(async () => {
    await server.reset();
    clock.set('2026-11-22T12:00:00.000Z');
  });

  it('creates a daily series and shows it on the day, idempotently', async () => {
    const alice = await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'зарядка', targetCount: 2, recurrence: { type: 'daily' } })
      .expect(201);

    assert.equal(created.body.data.recurrence.startDate, '2026-11-22');
    assert.equal(created.body.data.targetCount, 2);

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(day.body.data.tasks.length, 1);
    assert.equal(day.body.data.tasks[0].progress, 0);
    assert.equal(day.body.data.tasks[0].targetCount, 2);
    assert.equal(day.body.data.editable, true);

    const again = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(again.body.data.tasks.length, 1, 'no duplicate instances');

    assert.equal(await dayInstances.collection.countDocuments({ userId: alice._id }), 1);
  });

  it('materialises a multi-weekday series only on the selected weekdays', async () => {
    const alice = await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'спорт', recurrence: { type: 'weekly_days', weekdays: [4, 0, 2] } })
      .expect(201);
    assert.deepEqual(created.body.data.recurrence.weekdays, [0, 2, 4]);

    const week = await agent.get('/api/days?from=2026-11-23&to=2026-11-29').expect(200);
    const active = week.body.data.filter((row) => row.total > 0).map((row) => row.date);
    assert.deepEqual(active, ['2026-11-23', '2026-11-25', '2026-11-27']);

    const again = await agent.get('/api/days?from=2026-11-23&to=2026-11-29').expect(200);
    assert.deepEqual(again.body.data, week.body.data, 'no duplicates or drift');
    assert.equal(await dayInstances.collection.countDocuments({ userId: alice._id }), 3);
  });

  it('materialises weekly, every-n-days and one-off series on the right dates', async () => {
    await createUser('alice');
    const agent = await login('alice');

    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'недельное', recurrence: { type: 'weekly', weekday: 6 } })
      .expect(201);
    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'раз в три дня', recurrence: { type: 'every_n_days', intervalDays: 3 } })
      .expect(201);
    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'разовое', recurrence: { type: 'once' } })
      .expect(201);

    const sunday = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(sunday.body.data.tasks.map((task) => task.title).sort(), [
      'недельное',
      'раз в три дня',
      'разовое',
    ]);

    const monday = await agent.get('/api/days/2026-11-23').expect(200);
    assert.deepEqual(monday.body.data.tasks, []);

    const wednesday = await agent.get('/api/days/2026-11-25').expect(200);
    assert.deepEqual(
      wednesday.body.data.tasks.map((task) => task.title),
      ['раз в три дня'],
    );

    const nextSunday = await agent.get('/api/days/2026-11-29').expect(200);
    assert.deepEqual(
      nextSunday.body.data.tasks.map((task) => task.title),
      ['недельное'],
    );
  });

  it('drives the counter, closes at the target and reopens with minus', async () => {
    const alice = await createUser('alice');
    const agent = await login('alice');

    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'почистить зубы', targetCount: 2, recurrence: { type: 'once' } })
      .expect(201);

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const id = day.body.data.tasks[0].id;

    const first = await agent.patch(`/api/instances/${id}`).send({ delta: 1 }).expect(200);
    assert.equal(first.body.data.progress, 1);
    assert.equal(first.body.data.status, 'open');

    const second = await agent.patch(`/api/instances/${id}`).send({ delta: 1 }).expect(200);
    assert.equal(second.body.data.progress, 2);
    assert.equal(second.body.data.status, 'closed');

    const overflow = await agent.patch(`/api/instances/${id}`).send({ delta: 1 }).expect(409);
    assert.equal(overflow.body.error.code, 'already_closed');

    const back = await agent.patch(`/api/instances/${id}`).send({ delta: -1 }).expect(200);
    assert.equal(back.body.data.progress, 1);
    assert.equal(back.body.data.status, 'open');

    const closed = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(closed.body.data.isClosed, false);
    assert.equal(closed.body.data.summary.open, 1);

    const recorded = await events.collection.find({ userId: alice._id }).sort({ _id: 1 }).toArray();
    assert.deepEqual(
      recorded.map((event) => event.type),
      ['progress', 'completed', 'reopened'],
    );
  });

  it('skips a day and excludes it from closure', async () => {
    await createUser('alice');
    const agent = await login('alice');

    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'пропустить', recurrence: { type: 'once' } })
      .expect(201);

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const id = day.body.data.tasks[0].id;

    const skipped = await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(200);
    assert.equal(skipped.body.data.status, 'skipped');

    const afterSkip = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(afterSkip.body.data.summary.skipped, 1);
    assert.equal(afterSkip.body.data.summary.open, 0);
    assert.equal(afterSkip.body.data.isClosed, true);
  });

  it('moves a one-off task to another day', async () => {
    const alice = await createUser('alice');
    const agent = await login('alice');
    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'перенос', recurrence: { type: 'once' } })
      .expect(201);

    const source = await agent.get('/api/days/2026-11-22').expect(200);
    const moved = await agent
      .patch(`/api/instances/${source.body.data.tasks[0].id}`)
      .send({ date: '2026-11-24' })
      .expect(200);

    assert.equal(moved.body.data.date, '2026-11-24');
    const oldDay = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(oldDay.body.data.tasks, []);
    const newDay = await agent.get('/api/days/2026-11-24').expect(200);
    assert.equal(newDay.body.data.tasks.length, 1);
    assert.equal(newDay.body.data.tasks[0].title, 'перенос');

    const series = await seriesRepo.findById(moved.body.data.seriesId);
    assert.equal(series.recurrence.startDate, '2026-11-24');
    const recorded = await events.collection.find({ userId: alice._id }).toArray();
    assert.ok(recorded.some((event) => event.type === 'moved'));
  });

  it('moves one recurring occurrence and leaves a tombstone on the source day', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'weekly', weekday: 6, startDate: '2026-11-22' } });
    const agent = await login('alice');

    const source = await agent.get('/api/days/2026-11-22').expect(200);
    const moved = await agent
      .patch(`/api/instances/${source.body.data.tasks[0].id}`)
      .send({ date: '2026-11-24' })
      .expect(200);

    assert.equal(moved.body.data.recurrenceType, 'weekly');
    const oldDay = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(oldDay.body.data.tasks, []);
    const newDay = await agent.get('/api/days/2026-11-24').expect(200);
    assert.equal(newDay.body.data.tasks.length, 1);
    assert.equal(await dayInstances.collection.countDocuments({ userId: alice._id, date: '2026-11-22' }), 1);
    assert.equal(await dayInstances.collection.countDocuments({ userId: alice._id, date: '2026-11-24' }), 1);
  });

  it('rejects an occupied target, past dates and non-open tasks', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const source = await agent.get('/api/days/2026-11-20').expect(200);
    const sourceId = source.body.data.tasks[0].id;
    await agent.get('/api/days/2026-11-21').expect(200);
    await agent.get('/api/days/2026-11-22').expect(200);
    await agent.get('/api/days/2026-11-23').expect(200);

    const pastSource = await agent.patch(`/api/instances/${sourceId}`).send({ date: '2026-11-22' }).expect(403);
    assert.equal(pastSource.body.error.code, 'past_day_readonly');

    const today = await agent.get('/api/days/2026-11-22').expect(200);
    const todayId = today.body.data.tasks[0].id;
    const pastTarget = await agent.patch(`/api/instances/${todayId}`).send({ date: '2026-11-21' }).expect(403);
    assert.equal(pastTarget.body.error.code, 'past_day_readonly');
    const occupied = await agent.patch(`/api/instances/${todayId}`).send({ date: '2026-11-23' }).expect(409);
    assert.equal(occupied.body.error.code, 'target_occupied');
    const same = await agent.patch(`/api/instances/${todayId}`).send({ date: '2026-11-22' }).expect(400);
    assert.equal(same.body.error.code, 'validation_error');

    await agent.patch(`/api/instances/${todayId}`).send({ delta: 1 }).expect(200);
    const closed = await agent.patch(`/api/instances/${todayId}`).send({ date: '2026-11-24' }).expect(409);
    assert.equal(closed.body.error.code, 'not_open');
  });

  it('keeps past and future days read-only', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const past = await agent.get('/api/days/2026-11-20').expect(200);
    assert.equal(past.body.data.editable, false);

    const pastMutation = await agent
      .patch(`/api/instances/${past.body.data.tasks[0].id}`)
      .send({ delta: 1 })
      .expect(403);
    assert.equal(pastMutation.body.error.code, 'past_day_readonly');

    const future = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(future.body.data.editable, false);

    const futureMutation = await agent
      .patch(`/api/instances/${future.body.data.tasks[0].id}`)
      .send({ delta: 1 })
      .expect(403);
    assert.equal(futureMutation.body.error.code, 'future_day_readonly');

    const pastCreation = await agent
      .post('/api/days/2026-11-21/tasks')
      .send({ title: 'нельзя', recurrence: { type: 'once' } })
      .expect(403);
    assert.equal(pastCreation.body.error.code, 'past_day_readonly');
  });

  it('summarises a range and rejects oversized ranges', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const range = await agent.get('/api/days?from=2026-11-20&to=2026-11-24').expect(200);
    assert.equal(range.body.data.length, 5);
    assert.deepEqual(
      range.body.data.map((day) => day.status),
      ['open', 'open', 'open', 'open', 'open'],
    );
    assert.equal(range.body.data[0].total, 1);

    const oversized = await agent.get('/api/days?from=2026-01-01&to=2026-12-31').expect(400);
    assert.equal(oversized.body.error.code, 'invalid_range');

    const invalid = await agent.get('/api/days?from=2026-02-30&to=2026-03-01').expect(400);
    assert.equal(invalid.body.error.code, 'invalid_date');
  });

  it('applies series edits to open today/future instances, keeping closed snapshots', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'старое имя', recurrence: { type: 'daily' } })
      .expect(201);

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    await agent.patch(`/api/instances/${day.body.data.tasks[0].id}`).send({ delta: 1 }).expect(200);
    await agent.get('/api/days/2026-11-23').expect(200);

    await agent.patch(`/api/series/${created.body.data.id}`).send({ title: 'новое имя' }).expect(200);

    const today = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(today.body.data.tasks[0].title, 'старое имя', 'closed snapshot stays');

    const tomorrow = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(tomorrow.body.data.tasks[0].title, 'новое имя', 'open future follows the series');
  });

  it('creates a series with a reminder time and exposes it on the day', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'почистить зубы', reminderTime: '08:30', recurrence: { type: 'daily' } })
      .expect(201);
    assert.equal(created.body.data.reminderTime, '08:30');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(day.body.data.tasks[0].reminderTime, '08:30');

    const list = await agent.get('/api/series').expect(200);
    assert.equal(list.body.data[0].reminderTime, '08:30');
  });

  it('validates and clears the reminder time', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const invalid = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'x', reminderTime: '8:30', recurrence: { type: 'daily' } })
      .expect(400);
    assert.equal(invalid.body.error.details[0].field, 'reminderTime');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'x', reminderTime: '08:30', recurrence: { type: 'daily' } })
      .expect(201);

    const updated = await agent
      .patch(`/api/series/${created.body.data.id}`)
      .send({ reminderTime: '21:00' })
      .expect(200);
    assert.equal(updated.body.data.reminderTime, '21:00');

    const cleared = await agent.patch(`/api/series/${created.body.data.id}`).send({ reminderTime: null }).expect(200);
    assert.equal(cleared.body.data.reminderTime, null);
  });

  it('creates and updates the time of day', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'зарядка', timeOfDay: 'morning', recurrence: { type: 'daily' } })
      .expect(201);
    assert.equal(created.body.data.timeOfDay, 'morning');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(day.body.data.tasks[0].timeOfDay, 'morning');

    await agent.patch(`/api/series/${created.body.data.id}`).send({ timeOfDay: 'evening' }).expect(200);
    const evening = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(evening.body.data.tasks[0].timeOfDay, 'evening');

    const cleared = await agent.patch(`/api/series/${created.body.data.id}`).send({ timeOfDay: null }).expect(200);
    assert.equal(cleared.body.data.timeOfDay, null);
  });

  it('rejects an invalid time of day', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const invalid = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'x', timeOfDay: 'night', recurrence: { type: 'daily' } })
      .expect(400);
    assert.equal(invalid.body.error.details[0].field, 'timeOfDay');
  });

  it('creates, exposes and clears a note', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'чтение', note: '  читать перед сном  ', recurrence: { type: 'daily' } })
      .expect(201);
    assert.equal(created.body.data.note, 'читать перед сном');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(day.body.data.tasks[0].note, 'читать перед сном');

    const cleared = await agent.patch(`/api/series/${created.body.data.id}`).send({ note: null }).expect(200);
    assert.equal(cleared.body.data.note, null);

    const invalid = await agent
      .patch(`/api/series/${created.body.data.id}`)
      .send({ note: 'x'.repeat(501) })
      .expect(400);
    assert.equal(invalid.body.error.details[0].field, 'note');
  });

  it('stops a series from today, keeping the past', async () => {
    const alice = await createUser('alice');
    const series = await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    await agent.get('/api/days/2026-11-20').expect(200);
    await agent.get('/api/days/2026-11-22').expect(200);

    await agent.delete(`/api/series/${series._id}`).expect(204);

    const past = await agent.get('/api/days/2026-11-20').expect(200);
    assert.equal(past.body.data.tasks.length, 1);

    const today = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(today.body.data.tasks.length, 0);

    const tomorrow = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(tomorrow.body.data.tasks.length, 0);

    assert.equal((await seriesRepo.collection.findOne({ _id: series._id })).status, 'stopped');
  });

  it('handles weekly goals separately from days', async () => {
    await createUser('alice');
    const agent = await login('alice');

    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'спортзал', recurrence: { type: 'weekly_flexible' } })
      .expect(201);

    const week = await agent.get('/api/weeks/2026-W47').expect(200);
    assert.equal(week.body.data.goals.length, 1);
    assert.equal(week.body.data.editable, true);

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(day.body.data.tasks, [], 'weekly goals are not day instances');

    const id = week.body.data.goals[0].id;
    await agent.patch(`/api/week-instances/${id}`).send({ status: 'closed' }).expect(200);

    const updated = await agent.get('/api/weeks/2026-W47').expect(200);
    assert.equal(updated.body.data.goals[0].status, 'closed');
  });

  it('isolates days between users', async () => {
    const alice = await createUser('alice');
    const bob = await createUser('bob');
    await insertSeries(alice, { recurrence: { type: 'once', startDate: '2026-11-22' } });

    const aliceAgent = await login('alice');
    const bobAgent = await login('bob');

    const aliceDay = await aliceAgent.get('/api/days/2026-11-22').expect(200);
    assert.equal(aliceDay.body.data.tasks.length, 1);

    const bobDay = await bobAgent.get('/api/days/2026-11-22').expect(200);
    assert.equal(bobDay.body.data.tasks.length, 0);

    await bobAgent.patch(`/api/instances/${aliceDay.body.data.tasks[0].id}`).send({ delta: 1 }).expect(404);
    assert.equal(bob._id.equals(alice._id), false);
  });

  it('supports the service key with an explicit userId', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'once', startDate: '2026-11-22' } });

    const day = await svc('get', `/api/days/2026-11-22?userId=${alice._id}`).expect(200);
    assert.equal(day.body.data.tasks.length, 1);

    const missingUser = await svc('get', '/api/days/2026-11-22').expect(400);
    assert.equal(missingUser.body.error.code, 'validation_error');

    const unknown = await svc('get', `/api/days/2026-11-22?userId=${new ObjectId()}`).expect(404);
    assert.equal(unknown.body.error.code, 'not_found');
  });

  it('uses the user time zone for today', async () => {
    clock.set('2026-11-22T17:30:00.000Z');
    const alice = await createUser('alice', { timezone: 'Asia/Saigon' });
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const tomorrow = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(tomorrow.body.data.editable, true, '17:30Z is already tomorrow in Saigon');

    const yesterday = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(yesterday.body.data.editable, true, 'yesterday is editable until the end of today');

    const mutation = await agent
      .patch(`/api/instances/${yesterday.body.data.tasks[0].id}`)
      .send({ delta: 1 })
      .expect(200);
    assert.equal(mutation.body.data.progress, 1);

    const older = await agent.get('/api/days/2026-11-21').expect(200);
    const olderMutation = await agent
      .patch(`/api/instances/${older.body.data.tasks[0].id}`)
      .send({ delta: 1 })
      .expect(403);
    assert.equal(olderMutation.body.error.code, 'past_day_readonly');
  });

  it('closes yesterday at local midnight', async () => {
    clock.set('2026-11-22T23:59:00.000Z');
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const beforeMidnight = await agent.get('/api/days/2026-11-21').expect(200);
    assert.equal(beforeMidnight.body.data.editable, true);
    await agent.patch(`/api/instances/${beforeMidnight.body.data.tasks[0].id}`).send({ delta: 1 }).expect(200);

    clock.set('2026-11-23T00:00:00.000Z');

    const afterMidnight = await agent.get('/api/days/2026-11-21').expect(200);
    assert.equal(afterMidnight.body.data.editable, false);
    const denied = await agent
      .patch(`/api/instances/${afterMidnight.body.data.tasks[0].id}`)
      .send({ delta: 1 })
      .expect(403);
    assert.equal(denied.body.error.code, 'past_day_readonly');
  });

  it('skips and unskips yesterday, recording events', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const day = await agent.get('/api/days/2026-11-21').expect(200);
    const id = day.body.data.tasks[0].id;

    const skipped = await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(200);
    assert.equal(skipped.body.data.status, 'skipped');

    const already = await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(200);
    assert.equal(already.body.data.status, 'skipped');

    const reopened = await agent.patch(`/api/instances/${id}`).send({ status: 'open' }).expect(200);
    assert.equal(reopened.body.data.status, 'open');

    const again = await agent.patch(`/api/instances/${id}`).send({ status: 'open' }).expect(409);
    assert.equal(again.body.error.code, 'not_skipped');

    const recorded = await events.collection.find({ userId: alice._id }).sort({ _id: 1 }).toArray();
    assert.deepEqual(
      recorded.map((event) => event.type),
      ['skipped', 'unskipped'],
    );
  });

  it('refuses to skip an already closed task', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const id = day.body.data.tasks[0].id;
    await agent.patch(`/api/instances/${id}`).send({ delta: 1 }).expect(200);

    const denied = await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(409);
    assert.equal(denied.body.error.code, 'already_closed');
  });

  it('deletes one future occurrence without resurrecting it', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const first = await agent.get('/api/days/2026-11-24').expect(200);
    assert.equal(first.body.data.tasks.length, 1);
    assert.equal(first.body.data.tasks[0].recurrenceType, 'daily');
    const id = first.body.data.tasks[0].id;

    await agent.delete(`/api/instances/${id}`).expect(204);

    const resurrect = await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(404);
    assert.equal(resurrect.body.error.code, 'not_found');

    const after = await agent.get('/api/days/2026-11-24').expect(200);
    assert.deepEqual(after.body.data.tasks, []);
    const again = await agent.get('/api/days/2026-11-24').expect(200);
    assert.deepEqual(again.body.data.tasks, [], 'materialisation must not recreate a deleted day');

    const next = await agent.get('/api/days/2026-11-25').expect(200);
    assert.equal(next.body.data.tasks.length, 1, 'the series keeps other days');

    const range = await agent.get('/api/days?from=2026-11-24&to=2026-11-25').expect(200);
    assert.equal(range.body.data[0].total, 0);
    assert.equal(range.body.data[1].total, 1);

    const recorded = await events.collection.find({ userId: alice._id, type: 'deleted' }).toArray();
    assert.equal(recorded.length, 1);
  });

  it('deletes today and future tasks, but not the past or foreign ones', async () => {
    const alice = await createUser('alice');
    await createUser('bob');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');
    const bobAgent = await login('bob');

    const today = await agent.get('/api/days/2026-11-22').expect(200);
    await agent.delete(`/api/instances/${today.body.data.tasks[0].id}`).expect(204);
    const todayAfter = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(todayAfter.body.data.tasks, []);

    const past = await agent.get('/api/days/2026-11-21').expect(200);
    const pastDelete = await agent.delete(`/api/instances/${past.body.data.tasks[0].id}`).expect(403);
    assert.equal(pastDelete.body.error.code, 'past_day_readonly');

    const future = await agent.get('/api/days/2026-11-23').expect(200);
    await bobAgent.delete(`/api/instances/${future.body.data.tasks[0].id}`).expect(404);
  });

  it('deletes a closed task today and removes it from the range', async () => {
    const alice = await createUser('alice');
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const id = day.body.data.tasks[0].id;
    await agent.patch(`/api/instances/${id}`).send({ delta: 1 }).expect(200);

    await agent.delete(`/api/instances/${id}`).expect(204);

    const after = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(after.body.data.tasks, []);
    const range = await agent.get('/api/days?from=2026-11-22&to=2026-11-23').expect(200);
    assert.equal(range.body.data[0].total, 0);
  });

  it('removes closed tasks when stopping a series from today', async () => {
    const alice = await createUser('alice');
    const series = await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-22' } });
    const agent = await login('alice');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    await agent.patch(`/api/instances/${day.body.data.tasks[0].id}`).send({ delta: 1 }).expect(200);

    await agent.delete(`/api/series/${series._id}?from=2026-11-22`).expect(204);

    const today = await agent.get('/api/days/2026-11-22').expect(200);
    assert.deepEqual(today.body.data.tasks, []);
    const next = await agent.get('/api/days/2026-11-23').expect(200);
    assert.deepEqual(next.body.data.tasks, []);
  });

  it('deletes a one-off goal and stops its series', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-24/tasks')
      .send({ title: 'разово', recurrence: { type: 'once' } })
      .expect(201);

    const day = await agent.get('/api/days/2026-11-24').expect(200);
    assert.equal(day.body.data.tasks[0].recurrenceType, 'once');
    await agent.delete(`/api/instances/${day.body.data.tasks[0].id}`).expect(204);

    const after = await agent.get('/api/days/2026-11-24').expect(200);
    assert.deepEqual(after.body.data.tasks, []);

    const series = await agent.get('/api/series').expect(200);
    const doc = series.body.data.find((item) => item.id === created.body.data.id);
    assert.equal(doc.status, 'stopped');
  });

  it('stops a series from a future date without touching earlier days', async () => {
    const alice = await createUser('alice');
    const series = await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    await agent.get('/api/days/2026-11-23').expect(200);
    await agent.get('/api/days/2026-11-24').expect(200);

    const past = await agent.delete(`/api/series/${series._id}?from=2026-11-21`).expect(403);
    assert.equal(past.body.error.code, 'past_day_readonly');
    await agent.delete(`/api/series/${series._id}?from=nope`).expect(400);

    await agent.delete(`/api/series/${series._id}?from=2026-11-24`).expect(204);

    const before = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(before.body.data.tasks.length, 1);
    const stopDay = await agent.get('/api/days/2026-11-24').expect(200);
    assert.deepEqual(stopDay.body.data.tasks, []);
    const later = await agent.get('/api/days/2026-11-25').expect(200);
    assert.deepEqual(later.body.data.tasks, []);
  });

  it('rejects an inverted day range and a bad service key', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const range = await agent.get('/api/days?from=2026-11-25&to=2026-11-22').expect(400);
    assert.equal(range.body.error.code, 'invalid_range');

    await request(app).get('/api/days/2026-11-22').set('x-api-key', 'wrong-key').expect(401);
  });

  it('purges deleted tombstones when a series is stopped', async () => {
    const alice = await createUser('alice');
    const series = await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const day = await agent.get('/api/days/2026-11-24').expect(200);
    await agent.delete(`/api/instances/${day.body.data.tasks[0].id}`).expect(204);
    assert.equal(
      await dayInstances.collection.countDocuments({ userId: alice._id, seriesId: series._id, status: 'deleted' }),
      1,
    );

    await agent.delete(`/api/series/${series._id}?from=2026-11-24`).expect(204);
    assert.equal(
      await dayInstances.collection.countDocuments({ userId: alice._id, seriesId: series._id, status: 'deleted' }),
      0,
    );
    const after = await agent.get('/api/days/2026-11-24').expect(200);
    assert.deepEqual(after.body.data.tasks, []);
  });

  it('makes repeated future stops idempotent', async () => {
    const alice = await createUser('alice');
    const series = await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    await agent.get('/api/days/2026-11-23').expect(200);
    await agent.delete(`/api/series/${series._id}?from=2026-11-24`).expect(204);
    await agent.delete(`/api/series/${series._id}?from=2026-11-24`).expect(204);

    const before = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(before.body.data.tasks.length, 1);
    const after = await agent.get('/api/days/2026-11-24').expect(200);
    assert.deepEqual(after.body.data.tasks, []);
  });

  it('handles US DST spring-forward day boundaries', async () => {
    clock.set('2026-03-08T06:30:00.000Z');
    const alice = await createUser('alice', {
      timezone: 'America/New_York',
      createdAt: new Date('2026-02-01T00:00:00.000Z'),
    });
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-03-05' } });
    const agent = await login('alice');

    const today = await agent.get('/api/days/2026-03-08').expect(200);
    assert.equal(today.body.data.today, '2026-03-08');
    assert.equal(today.body.data.editable, true);
    const yesterday = await agent.get('/api/days/2026-03-07').expect(200);
    assert.equal(yesterday.body.data.editable, true);
    const older = await agent.get('/api/days/2026-03-06').expect(200);
    assert.equal(older.body.data.editable, false);

    clock.set('2026-03-08T07:30:00.000Z');
    const afterTransition = await agent.get('/api/days/2026-03-08').expect(200);
    assert.equal(afterTransition.body.data.today, '2026-03-08');
    assert.equal(afterTransition.body.data.editable, true);
  });

  it('handles US DST fall-back and the following midnight', async () => {
    clock.set('2026-11-01T05:30:00.000Z');
    const alice = await createUser('alice', {
      timezone: 'America/New_York',
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
    });
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-10-28' } });
    const agent = await login('alice');

    const before = await agent.get('/api/days/2026-11-01').expect(200);
    assert.equal(before.body.data.today, '2026-11-01');
    assert.equal(before.body.data.editable, true);

    clock.set('2026-11-01T06:30:00.000Z');
    const afterFallback = await agent.get('/api/days/2026-11-01').expect(200);
    assert.equal(afterFallback.body.data.today, '2026-11-01');

    clock.set('2026-11-02T04:59:59.000Z');
    const lateSunday = await agent.get('/api/days/2026-11-01').expect(200);
    assert.equal(lateSunday.body.data.today, '2026-11-01');
    assert.equal(lateSunday.body.data.editable, true);

    clock.set('2026-11-02T05:00:00.000Z');
    const monday = await agent.get('/api/days/2026-11-02').expect(200);
    assert.equal(monday.body.data.today, '2026-11-02');
    const sunday = await agent.get('/api/days/2026-11-01').expect(200);
    assert.equal(sunday.body.data.editable, true);
  });

  it('handles a half-hour zone boundary in the API', async () => {
    clock.set('2026-11-22T18:29:59.000Z');
    const alice = await createUser('alice', {
      timezone: 'Asia/Kolkata',
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
    });
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-20' } });
    const agent = await login('alice');

    const before = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(before.body.data.today, '2026-11-22');
    assert.equal(before.body.data.editable, true);

    clock.set('2026-11-22T18:30:00.000Z');
    const after = await agent.get('/api/days/2026-11-23').expect(200);
    assert.equal(after.body.data.today, '2026-11-23');
    const previous = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(previous.body.data.editable, true);
    const older = await agent.get('/api/days/2026-11-21').expect(200);
    assert.equal(older.body.data.editable, false);
  });

  it('rejects malformed dates and weeks', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const badDate = await agent.get('/api/days/2026-02-30').expect(400);
    assert.equal(badDate.body.error.code, 'invalid_date');

    const badWeek = await agent.get('/api/weeks/2026-W60').expect(400);
    assert.equal(badWeek.body.error.code, 'invalid_week');
  });
});

describe('day security and concurrency', { skip: skipReason }, () => {
  beforeEach(async () => {
    await server.reset();
    clock.set('2026-11-22T12:00:00.000Z');
  });

  it('applies parallel increments without losing one', async () => {
    await createUser('alice');
    const agent = await login('alice');

    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'дважды', targetCount: 2, recurrence: { type: 'once' } })
      .expect(201);

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const id = day.body.data.tasks[0].id;

    const [first, second] = await Promise.all([
      agent.patch(`/api/instances/${id}`).send({ delta: 1 }),
      agent.patch(`/api/instances/${id}`).send({ delta: 1 }),
    ]);

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);

    const after = await agent.get('/api/days/2026-11-22').expect(200);
    assert.equal(after.body.data.tasks[0].progress, 2);
    assert.equal(after.body.data.tasks[0].status, 'closed');
  });

  it('rejects data mutations from a foreign origin', async () => {
    await createUser('alice');
    const agent = await login('alice');

    const created = await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'csrf', recurrence: { type: 'once' } })
      .expect(201);

    const foreignTask = await agent
      .post('/api/days/2026-11-22/tasks')
      .set('Host', 'localhost:3000')
      .set('Origin', 'https://evil.example')
      .send({ title: 'csrf2', recurrence: { type: 'once' } })
      .expect(403);
    assert.equal(foreignTask.body.error.code, 'forbidden_origin');

    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const instanceId = day.body.data.tasks[0].id;

    const foreignPatch = await agent
      .patch(`/api/instances/${instanceId}`)
      .set('Host', 'localhost:3000')
      .set('Origin', 'https://evil.example')
      .send({ delta: 1 })
      .expect(403);
    assert.equal(foreignPatch.body.error.code, 'forbidden_origin');

    await agent
      .delete(`/api/series/${created.body.data.id}`)
      .set('Host', 'localhost:3000')
      .set('Origin', 'https://evil.example')
      .expect(403);
  });

  it('lets the service key mutate days for an explicit user', async () => {
    const alice = await createUser('alice');

    const created = await svc('post', `/api/days/2026-11-22/tasks?userId=${alice._id}`)
      .send({ title: 'сервис', targetCount: 2, recurrence: { type: 'daily' } })
      .expect(201);
    assert.match(created.body.data.id, /^[0-9a-f]{24}$/);

    const day = await svc('get', `/api/days/2026-11-22?userId=${alice._id}`).expect(200);
    const instanceId = day.body.data.tasks[0].id;

    const changed = await svc('patch', `/api/instances/${instanceId}?userId=${alice._id}`)
      .send({ delta: 1 })
      .expect(200);
    assert.equal(changed.body.data.progress, 1);

    const weekly = await svc('post', `/api/days/2026-11-22/tasks?userId=${alice._id}`)
      .send({ title: 'гибкая', recurrence: { type: 'weekly_flexible' } })
      .expect(201);
    assert.match(weekly.body.data.id, /^[0-9a-f]{24}$/);

    const week = await svc('get', `/api/weeks/2026-W47?userId=${alice._id}`).expect(200);
    const goalId = week.body.data.goals[0].id;
    await svc('patch', `/api/week-instances/${goalId}?userId=${alice._id}`).send({ status: 'closed' }).expect(200);

    await svc('delete', `/api/series/${created.body.data.id}?userId=${alice._id}`).expect(204);

    const missing = await svc('post', '/api/days/2026-11-22/tasks')
      .send({ title: 'x', recurrence: { type: 'once' } })
      .expect(400);
    assert.equal(missing.body.error.code, 'validation_error');

    const unknown = await svc('get', `/api/days/2026-11-22?userId=${new ObjectId()}`).expect(404);
    assert.equal(unknown.body.error.code, 'not_found');
  });

  it('guards weekly goals by the current week', async () => {
    const alice = await createUser('alice');
    const series = await insertSeries(alice, { recurrence: { type: 'weekly_flexible', startDate: '2026-11-01' } });
    const agent = await login('alice');

    const past = await insertWeekInstance(alice, series._id, '2026-W46');
    const current = await insertWeekInstance(alice, series._id, '2026-W47');
    const future = await insertWeekInstance(alice, series._id, '2026-W48');

    const pastRes = await agent.patch(`/api/week-instances/${past}`).send({ status: 'closed' }).expect(403);
    assert.equal(pastRes.body.error.code, 'past_week_readonly');

    const futureRes = await agent.patch(`/api/week-instances/${future}`).send({ status: 'closed' }).expect(403);
    assert.equal(futureRes.body.error.code, 'future_week_readonly');

    await agent.patch(`/api/week-instances/${current}`).send({ status: 'closed' }).expect(200);

    const invalid = await agent.patch(`/api/week-instances/${current}`).send({ status: 'maybe' }).expect(400);
    assert.equal(invalid.body.error.code, 'validation_error');
  });

  it('rejects unauthenticated day endpoints', async () => {
    await request(app).get('/api/days/2026-11-22').expect(401);
    await request(app).patch('/api/instances/507f1f77bcf86cd799439011').send({ delta: 1 }).expect(401);
    await request(app).get('/api/weeks/2026-W47').expect(401);
    await request(app).get('/api/series').expect(401);
    await request(app).post('/api/days/2026-11-22/tasks').send({ title: 'x' }).expect(401);
  });

  it('hides foreign series and weekly goals', async () => {
    const alice = await createUser('alice');
    await createUser('bob');
    const series = await insertSeries(alice, { recurrence: { type: 'weekly_flexible', startDate: '2026-11-01' } });
    const goal = await insertWeekInstance(alice, series._id, '2026-W47');

    const bobAgent = await login('bob');

    await bobAgent.patch(`/api/series/${series._id}`).send({ title: 'hijack' }).expect(404);
    await bobAgent.delete(`/api/series/${series._id}`).expect(404);
    await bobAgent.patch(`/api/week-instances/${goal}`).send({ status: 'closed' }).expect(404);
  });

  it('validates delta and makes skip idempotent', async () => {
    await createUser('alice');
    const agent = await login('alice');

    await agent
      .post('/api/days/2026-11-22/tasks')
      .send({ title: 'валидация', recurrence: { type: 'once' } })
      .expect(201);
    const day = await agent.get('/api/days/2026-11-22').expect(200);
    const id = day.body.data.tasks[0].id;

    const zero = await agent.patch(`/api/instances/${id}`).send({ delta: 0 }).expect(400);
    assert.equal(zero.body.error.code, 'validation_error');

    const fractional = await agent.patch(`/api/instances/${id}`).send({ delta: 1.5 }).expect(400);
    assert.equal(fractional.body.error.code, 'validation_error');

    await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(200);
    const second = await agent.patch(`/api/instances/${id}`).send({ status: 'skipped' }).expect(200);
    assert.equal(second.body.data.status, 'skipped');
  });

  it('does not materialise days before registration', async () => {
    const alice = await createUser('alice', { createdAt: new Date('2026-11-20T00:00:00.000Z') });
    await insertSeries(alice, { recurrence: { type: 'daily', startDate: '2026-11-01' } });
    const agent = await login('alice');

    const before = await agent.get('/api/days/2026-11-15').expect(200);
    assert.equal(before.body.data.tasks.length, 0);

    const onRegistration = await agent.get('/api/days/2026-11-20').expect(200);
    assert.equal(onRegistration.body.data.tasks.length, 1);
  });

  it('accepts a 62-day range but rejects 63', async () => {
    await createUser('alice');
    const agent = await login('alice');

    await agent.get('/api/days?from=2026-09-22&to=2026-11-22').expect(200);
    const tooLong = await agent.get('/api/days?from=2026-09-21&to=2026-11-22').expect(400);
    assert.equal(tooLong.body.error.code, 'invalid_range');
  });
});

after(() => server.close());
