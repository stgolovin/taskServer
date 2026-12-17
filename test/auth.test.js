import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import request from 'supertest';

// Configure before importing modules that read process.env.
process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'auth_test';
process.env.LOG_LEVEL = 'error';

const { createTestServer } = await import('./helpers/server.js');

const server = await createTestServer({ dbName: 'auth_test' });
const { app, users, sessionsRepo, buildApp, clock } = server;
const skipReason = server.skipReason;

const SID = (res) => {
  const header = res.headers['set-cookie'] ?? [];
  const raw = header.find((cookie) => cookie.startsWith('sid='));
  return raw ?? null;
};

describe('auth API', { skip: skipReason }, () => {
  beforeEach(async () => {
    await server.reset();
  });

  it('registers the first user as admin and signs them in', async () => {
    const agent = request.agent(app);

    const res = await agent
      .post('/api/auth/register')
      .send({ username: '  Alice ', password: 'correct horse' })
      .expect(201);

    assert.equal(res.body.data.user.username, 'alice');
    assert.equal(res.body.data.user.role, 'admin');
    assert.equal(res.body.data.user.status, 'active');
    assert.equal(res.body.data.user.createdAt, clock.now().toISOString());
    assert.equal('passwordHash' in res.body.data.user, false);

    const cookie = SID(res);
    assert.ok(cookie, 'session cookie is set');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Max-Age=604800/);

    const me = await agent.get('/api/auth/me').expect(200);
    assert.equal(me.body.data.user.username, 'alice');
    assert.equal(me.body.data.user.role, 'admin');
  });

  it('registers later users as regular users', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'bob', password: 'another pass' })
      .expect(201);

    assert.equal(res.body.data.user.role, 'user');
  });

  it('rejects a duplicate username case-insensitively', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'ALICE', password: 'correct horse' })
      .expect(409);

    assert.equal(res.body.error.code, 'username_taken');
  });

  it('validates registration payloads', async () => {
    const cases = [
      [{ username: 'ab', password: 'correct horse' }, 'username'],
      [{ username: 'bad name', password: 'correct horse' }, 'username'],
      [{ username: 'alice', password: 'short' }, 'password'],
      [{}, 'username'],
    ];

    for (const [body, field] of cases) {
      const res = await request(app).post('/api/auth/register').send(body).expect(400);
      assert.equal(res.body.error.code, 'validation_error');
      assert.ok(res.body.error.details.some((detail) => detail.field === field));
    }
  });

  it('closes registration when disabled', async () => {
    const closed = buildApp({ registrationOpen: false });

    const res = await request(closed)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(403);

    assert.equal(res.body.error.code, 'registration_closed');
  });

  it('enforces exactly one admin via a unique partial index', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    await assert.rejects(
      users.collection.insertOne({
        username: 'second-admin',
        passwordHash: 'x',
        role: 'admin',
        status: 'active',
        createdAt: new Date(),
      }),
      (error) => error.code === 11000,
    );
  });

  it('logs in with the right password and returns a session', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);
    const agent = request.agent(app);

    const res = await agent.post('/api/auth/login').send({ username: 'ALICE', password: 'correct horse' }).expect(200);

    assert.equal(res.body.data.user.username, 'alice');
    assert.ok(SID(res));

    await agent.get('/api/auth/me').expect(200);
  });

  it('rejects a wrong password with a generic message', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'wrong horse' })
      .expect(401);

    assert.equal(res.body.error.code, 'unauthorized');
    assert.match(res.body.error.message, /Неверный логин или пароль/);
  });

  it('returns the same generic error for unknown users as for wrong passwords', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'nobody', password: 'whatever pass' })
      .expect(401);

    assert.match(res.body.error.message, /Неверный логин или пароль/);
  });

  it('refuses a disabled account even with the right password', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);
    await users.collection.updateOne({ username: 'alice' }, { $set: { status: 'disabled' } });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(403);

    assert.equal(res.body.error.code, 'account_disabled');
  });

  it('rate limits repeated failures per username', async () => {
    await request(app).post('/api/auth/register').send({ username: 'bob', password: 'correct horse' }).expect(201);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(app).post('/api/auth/login').send({ username: 'bob', password: 'wrong pass' }).expect(401);
    }

    const limited = await request(app)
      .post('/api/auth/login')
      .send({ username: 'bob', password: 'correct horse' })
      .expect(429);

    assert.equal(limited.body.error.code, 'rate_limited');
    assert.ok(Number(limited.headers['retry-after']) > 0);

    await request(app).post('/api/auth/login').send({ username: 'alice', password: 'wrong pass' }).expect(401);
  });

  it('logs out idempotently and destroys the session', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
    await agent.post('/api/auth/logout').expect(204);
  });

  it('requires a session for /me', async () => {
    await request(app).get('/api/auth/me').expect(401);
  });

  it('rejects an expired session', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' });
    assert.equal(res.status, 201);

    await sessionsRepo.collection.updateMany({}, { $set: { expiresAt: new Date(clock.now().getTime() - 1000) } });

    await agent.get('/api/auth/me').expect(401);
    assert.equal(await sessionsRepo.collection.countDocuments(), 0);
  });

  it('rejects a session whose user was disabled and deletes it', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);
    await users.collection.updateOne({ username: 'alice' }, { $set: { status: 'disabled' } });

    await agent.get('/api/auth/me').expect(401);
    assert.equal(await sessionsRepo.collection.countDocuments(), 0);
  });

  it('changes the password, revoking other sessions but keeping the current one', async () => {
    const first = request.agent(app);
    const second = request.agent(app);

    await first.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);
    await second.post('/api/auth/login').send({ username: 'alice', password: 'correct horse' }).expect(200);

    await first
      .post('/api/auth/password')
      .send({ currentPassword: 'correct horse', newPassword: 'brand new password' })
      .expect(204);

    await first.get('/api/auth/me').expect(200);
    await second.get('/api/auth/me').expect(401);

    await request(app).post('/api/auth/login').send({ username: 'alice', password: 'correct horse' }).expect(401);
    await request(app).post('/api/auth/login').send({ username: 'alice', password: 'brand new password' }).expect(200);
  });

  it('rejects a wrong current password and a weak new one', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    const wrong = await agent
      .post('/api/auth/password')
      .send({ currentPassword: 'nope', newPassword: 'brand new password' })
      .expect(401);
    assert.equal(wrong.body.error.code, 'invalid_password');

    const weak = await agent
      .post('/api/auth/password')
      .send({ currentPassword: 'correct horse', newPassword: 'short' })
      .expect(400);
    assert.equal(weak.body.error.code, 'validation_error');
  });

  it('rejects state-changing requests from a foreign origin', async () => {
    await request(app).post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    const bad = await request(app)
      .post('/api/auth/login')
      .set('Host', 'localhost:3000')
      .set('Origin', 'https://evil.example')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(403);
    assert.equal(bad.body.error.code, 'forbidden_origin');

    await request(app)
      .post('/api/auth/login')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(200);
  });

  it('never exposes password hashes', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(201);

    assert.equal(JSON.stringify(res.body).includes('scrypt$'), false);
  });
});

describe('user time zone', { skip: skipReason }, () => {
  beforeEach(async () => {
    await server.reset();
  });

  it('stores the chosen zone at registration', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse', timezone: 'Asia/Saigon' })
      .expect(201);

    assert.equal(res.body.data.user.timezone, 'Asia/Saigon');
    assert.equal((await users.findByUsername('alice')).timezone, 'Asia/Saigon');
  });

  it('defaults to UTC when the zone is omitted', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(201);

    assert.equal(res.body.data.user.timezone, 'UTC');
  });

  it('rejects an unknown zone', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse', timezone: 'Mars/Olympus' })
      .expect(400);

    assert.equal(res.body.error.code, 'validation_error');
    assert.ok(res.body.error.details.some((detail) => detail.field === 'timezone'));
  });

  it('changes the zone through the profile endpoint', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    const updated = await agent.patch('/api/auth/me').send({ timezone: 'Europe/Berlin' }).expect(200);
    assert.equal(updated.body.data.user.timezone, 'Europe/Berlin');

    const me = await agent.get('/api/auth/me').expect(200);
    assert.equal(me.body.data.user.timezone, 'Europe/Berlin');

    // Browsers may list a modern IANA alias that Node's ICU resolves differently.
    const alias = await agent.patch('/api/auth/me').send({ timezone: 'Asia/Ho_Chi_Minh' }).expect(200);
    assert.equal(alias.body.data.user.timezone, 'Asia/Ho_Chi_Minh');
    const afterAlias = await agent.get('/api/auth/me').expect(200);
    assert.equal(afterAlias.body.data.user.timezone, 'Asia/Ho_Chi_Minh');

    await agent.patch('/api/auth/me').send({ timezone: 'Not/AZone' }).expect(400);
    await agent.patch('/api/auth/me').send({ timezone: 'asia/saigon' }).expect(400);
  });

  it('requires a session to change the zone', async () => {
    await request(app).patch('/api/auth/me').send({ timezone: 'UTC' }).expect(401);
  });
});

describe('notification settings', { skip: skipReason }, () => {
  beforeEach(async () => {
    await server.reset();
  });

  it('returns disabled settings with a 09:00 default for new accounts', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(201);

    assert.deepEqual(res.body.data.user.notifications, { enabled: false, summaryTime: '09:00' });
  });

  it('returns the defaults for accounts created before push existed', async () => {
    await server.createUser('legacy');
    const agent = await server.loginAs('legacy');

    const me = await agent.get('/api/auth/me').expect(200);
    assert.deepEqual(me.body.data.user.notifications, { enabled: false, summaryTime: '09:00' });
  });

  it('updates notification settings through the profile endpoint', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    const updated = await agent
      .patch('/api/auth/me')
      .send({ notifications: { enabled: true, summaryTime: '08:15' } })
      .expect(200);
    assert.deepEqual(updated.body.data.user.notifications, { enabled: true, summaryTime: '08:15' });

    const stored = await server.users.findByUsername('alice');
    assert.deepEqual(stored.notifications, { enabled: true, summaryTime: '08:15' });

    const me = await agent.get('/api/auth/me').expect(200);
    assert.deepEqual(me.body.data.user.notifications, { enabled: true, summaryTime: '08:15' });
  });

  it('keeps the current summary time when only enabled changes', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    await agent
      .patch('/api/auth/me')
      .send({ notifications: { enabled: true, summaryTime: '07:30' } })
      .expect(200);
    const updated = await agent
      .patch('/api/auth/me')
      .send({ notifications: { enabled: false } })
      .expect(200);

    assert.deepEqual(updated.body.data.user.notifications, { enabled: false, summaryTime: '07:30' });
  });

  it('updates time zone and notifications together', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    const updated = await agent
      .patch('/api/auth/me')
      .send({ timezone: 'Asia/Saigon', notifications: { enabled: true, summaryTime: '18:45' } })
      .expect(200);

    assert.equal(updated.body.data.user.timezone, 'Asia/Saigon');
    assert.deepEqual(updated.body.data.user.notifications, { enabled: true, summaryTime: '18:45' });
  });

  it('rejects malformed notification settings', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    for (const notifications of [
      'enabled',
      null,
      {},
      { enabled: 'yes' },
      { enabled: true, summaryTime: '9:00' },
      { enabled: true, summaryTime: '24:00' },
    ]) {
      const res = await agent.patch('/api/auth/me').send({ notifications }).expect(400);
      assert.equal(res.body.error.code, 'validation_error', JSON.stringify(notifications));
      assert.ok(res.body.error.details.some((detail) => detail.field.startsWith('notifications')));
    }
  });

  it('requires a session to change notification settings', async () => {
    await request(app)
      .patch('/api/auth/me')
      .send({ notifications: { enabled: true, summaryTime: '09:00' } })
      .expect(401);
  });
});

after(() => server.close());

describe('password change rate limit', { skip: skipReason }, () => {
  beforeEach(async () => {
    await server.reset();
  });

  it('rate limits repeated wrong current passwords', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ username: 'alice', password: 'correct horse' }).expect(201);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await agent
        .post('/api/auth/password')
        .send({ currentPassword: 'wrong', newPassword: 'brand new password' })
        .expect(401);
    }

    const limited = await agent
      .post('/api/auth/password')
      .send({ currentPassword: 'correct horse', newPassword: 'brand new password' })
      .expect(429);

    assert.equal(limited.body.error.code, 'rate_limited');
    assert.ok(Number(limited.headers['retry-after']) > 0);
  });
});
