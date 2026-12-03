import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import request from 'supertest';

process.env.API_KEY = 'test-api-key';
process.env.MONGODB_DB = 'push_test';
process.env.LOG_LEVEL = 'error';

const { createTestServer } = await import('./helpers/server.js');

const server = await createTestServer({ dbName: 'push_test' });
const { app } = server;
const skipReason = server.skipReason;

const ENDPOINT = 'https://push.example.com/send/abc123';
const KEYS = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) };

function subscription(overrides = {}) {
  return { endpoint: ENDPOINT, keys: KEYS, ...overrides };
}

describe('push API', { skip: skipReason }, () => {
  beforeEach(() => server.reset());
  after(() => server.close());

  it('exposes the VAPID public key', async () => {
    const res = await request(app).get('/api/push/config').expect(200);
    assert.deepEqual(res.body.data, { enabled: true, publicKey: 'test-public-key' });
  });

  it('reports push unavailable without VAPID keys', async () => {
    const disabled = server.buildApp({ vapid: null });

    const config = await request(disabled).get('/api/push/config').expect(200);
    assert.deepEqual(config.body.data, { enabled: false, publicKey: null });

    await server.createUser('alice');
    const agent = request.agent(disabled);
    await agent.post('/api/auth/login').send({ username: 'alice', password: 'correct horse' }).expect(200);

    const res = await agent.post('/api/push/subscriptions').send(subscription()).expect(503);
    assert.equal(res.body.error.code, 'push_unavailable');
  });

  it('requires a session for subscriptions', async () => {
    await request(app).get('/api/push/subscriptions').expect(401);
    await request(app).post('/api/push/subscriptions').send(subscription()).expect(401);
    await request(app).delete('/api/push/subscriptions/6b0291ee73b4f129b018ab15').expect(401);
  });

  it('stores a subscription for the signed-in user', async () => {
    const alice = await server.createUser('alice');
    const agent = await server.loginAs('alice');

    const res = await agent
      .post('/api/push/subscriptions')
      .set('user-agent', 'iPhone Safari')
      .send(subscription())
      .expect(201);

    const { id, endpoint, userAgent } = res.body.data;
    assert.match(id, /^[0-9a-f]{24}$/);
    assert.equal(endpoint, ENDPOINT);
    assert.equal(userAgent, 'iPhone Safari');
    assert.equal('keys' in res.body.data, false);

    const stored = await server.pushSubscriptions.findByEndpoint(ENDPOINT);
    assert.equal(String(stored.userId), String(alice._id));
    assert.deepEqual(stored.keys, KEYS);

    const list = await agent.get('/api/push/subscriptions').expect(200);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].endpoint, ENDPOINT);
  });

  it('is idempotent per endpoint and refreshes lastSeenAt', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    const first = await agent.post('/api/push/subscriptions').send(subscription()).expect(201);
    const storedAtFirst = await server.pushSubscriptions.findByEndpoint(ENDPOINT);
    server.clock.set('2026-11-22T12:05:00.000Z');

    const second = await agent.post('/api/push/subscriptions').send(subscription()).expect(200);
    assert.equal(second.body.data.id, first.body.data.id);

    const stored = await server.pushSubscriptions.findByEndpoint(ENDPOINT);
    assert.notEqual(stored.lastSeenAt.getTime(), storedAtFirst.lastSeenAt.getTime());

    const list = await agent.get('/api/push/subscriptions').expect(200);
    assert.equal(list.body.data.length, 1);
  });

  it('rejects malformed subscriptions', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    for (const body of [
      {},
      { endpoint: 'http://push.example.com/send/abc123', keys: KEYS },
      { endpoint: ENDPOINT, keys: {} },
      { endpoint: ENDPOINT, keys: { p256dh: 'short', auth: 'short' } },
      { endpoint: ENDPOINT, keys: { p256dh: 'B'.repeat(87) } },
    ]) {
      const res = await agent.post('/api/push/subscriptions').send(body).expect(400);
      assert.equal(res.body.error.code, 'validation_error', JSON.stringify(body));
    }
  });

  it('caps the number of devices per user', async () => {
    await server.createUser('alice');
    const agent = await server.loginAs('alice');

    for (let index = 0; index < 10; index += 1) {
      await agent
        .post('/api/push/subscriptions')
        .send(subscription({ endpoint: `${ENDPOINT}/${index}` }))
        .expect(201);
    }

    const res = await agent
      .post('/api/push/subscriptions')
      .send(subscription({ endpoint: `${ENDPOINT}/overflow` }))
      .expect(409);
    assert.equal(res.body.error.code, 'too_many_subscriptions');
  });

  it('moves a known endpoint to the user who subscribes last', async () => {
    await server.createUser('alice');
    const bob = await server.createUser('bob');
    const aliceAgent = await server.loginAs('alice');
    const bobAgent = await server.loginAs('bob');

    await aliceAgent.post('/api/push/subscriptions').send(subscription()).expect(201);
    await bobAgent.post('/api/push/subscriptions').send(subscription()).expect(200);

    const stored = await server.pushSubscriptions.findByEndpoint(ENDPOINT);
    assert.equal(String(stored.userId), String(bob._id));

    const aliceList = await aliceAgent.get('/api/push/subscriptions').expect(200);
    assert.deepEqual(aliceList.body.data, []);
  });

  it('deletes only the owner’s subscription', async () => {
    await server.createUser('alice');
    await server.createUser('bob');
    const aliceAgent = await server.loginAs('alice');
    const bobAgent = await server.loginAs('bob');

    const created = await aliceAgent.post('/api/push/subscriptions').send(subscription()).expect(201);
    const id = created.body.data.id;

    const foreign = await bobAgent.delete(`/api/push/subscriptions/${id}`).expect(404);
    assert.equal(foreign.body.error.code, 'not_found');

    await aliceAgent.delete(`/api/push/subscriptions/${id}`).expect(204);
    const list = await aliceAgent.get('/api/push/subscriptions').expect(200);
    assert.deepEqual(list.body.data, []);

    await aliceAgent.delete(`/api/push/subscriptions/${id}`).expect(404);
    await aliceAgent.delete('/api/push/subscriptions/not-an-id').expect(404);
  });
});
