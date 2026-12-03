import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPushSender } from '../../src/services/pushSender.js';

const VAPID = { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:ops@example.com' };
const SUBSCRIPTION = {
  _id: 'ignored',
  endpoint: 'https://push.example.com/send/abc',
  keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
};
const PAYLOAD = { title: 'Задачи', body: 'Незакрытых задач: 3', url: '/day/2026-12-03', tag: 'daily-2026-12-03' };

function fakeSend(result) {
  const calls = [];
  async function send(...args) {
    calls.push(args);
    if (result instanceof Error) throw result;
    return result;
  }
  return { send, calls };
}

function errorWithStatus(statusCode) {
  const error = new Error(`push failed with ${statusCode}`);
  error.statusCode = statusCode;
  return error;
}

describe('push sender', () => {
  it('requires the full VAPID configuration', () => {
    assert.throws(() => createPushSender({}), /VAPID/);
    assert.throws(() => createPushSender({ vapid: { publicKey: 'p', privateKey: 'k' } }), /VAPID/);
  });

  it('signs and sends the JSON payload with the VAPID details', async () => {
    const { send, calls } = fakeSend({ statusCode: 201 });
    const sender = createPushSender({ vapid: VAPID, send });

    const result = await sender.send(SUBSCRIPTION, PAYLOAD);

    assert.deepEqual(result, { delivered: true, gone: false, statusCode: null });
    assert.equal(calls.length, 1);
    const [subscription, payload, options] = calls[0];
    assert.deepEqual(subscription, { endpoint: SUBSCRIPTION.endpoint, keys: SUBSCRIPTION.keys });
    assert.deepEqual(JSON.parse(payload), PAYLOAD);
    assert.deepEqual(options.vapidDetails, VAPID);
    assert.ok(options.TTL > 0);
  });

  it('reports expired subscriptions as gone', async () => {
    for (const statusCode of [404, 410]) {
      const { send } = fakeSend(errorWithStatus(statusCode));
      const result = await createPushSender({ vapid: VAPID, send }).send(SUBSCRIPTION, PAYLOAD);
      assert.deepEqual(result, { delivered: false, gone: true, statusCode });
    }
  });

  it('keeps retryable failures retryable', async () => {
    for (const statusCode of [429, 500, 503, null]) {
      const error = statusCode === null ? new Error('network down') : errorWithStatus(statusCode);
      const { send } = fakeSend(error);
      const result = await createPushSender({ vapid: VAPID, send }).send(SUBSCRIPTION, PAYLOAD);
      assert.equal(result.delivered, false);
      assert.equal(result.gone, false);
      assert.equal(result.statusCode, statusCode);
    }
  });
});
