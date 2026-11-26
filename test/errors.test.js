import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';

process.env.API_KEY = 'test-api-key';
process.env.LOG_LEVEL = 'error';

const { createApp } = await import('../src/app.js');
const { createLogger } = await import('../src/lib/logger.js');

const logger = createLogger({ level: 'error', stream: { write() {} } });

const failingAuth = {
  async register() {
    throw new Error('boom: internal detail');
  },
};

const app = createApp({
  db: {},
  logger,
  apiKey: 'test-api-key',
  auth: failingAuth,
  users: {},
  sessionService: { ttlMs: 60_000 },
});

describe('error handling', () => {
  it('hides internal errors behind the JSON envelope and a request id', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'correct horse' })
      .expect(500);

    assert.equal(res.body.error.code, 'internal_error');
    assert.equal(res.body.error.message, 'Internal server error');
    assert.match(res.body.error.requestId, /^[0-9a-f-]{36}$/);
    assert.equal(res.headers['x-request-id'], res.body.error.requestId);
    assert.equal(JSON.stringify(res.body).includes('boom'), false, 'no internal details leak');
  });

  it('rejects payloads above the JSON limit with 413', async () => {
    const huge = JSON.stringify({ username: 'a'.repeat(70_000), password: 'correct horse' });
    const res = await request(app)
      .post('/api/auth/register')
      .set('content-type', 'application/json')
      .send(huge)
      .expect(413);

    assert.equal(res.body.error.code, 'payload_too_large');
  });

  it('rejects malformed JSON with 400 and a request id', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('content-type', 'application/json')
      .send('{"username":')
      .expect(400);

    assert.equal(res.body.error.code, 'invalid_json');
    assert.ok(res.body.error.requestId);
  });

  it('keeps the error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/nope').set('x-api-key', 'test-api-key').expect(404);

    assert.equal(res.body.error.code, 'not_found');
    assert.match(res.body.error.requestId, /^[0-9a-f-]{36}$/);
  });
});
