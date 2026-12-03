import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../../src/config.js';

const base = { API_KEY: 'test-key' };

describe('configuration', () => {
  it('uses documented defaults', () => {
    const config = loadConfig(base);
    assert.equal(config.port, 3000);
    assert.equal(config.mongoUri, 'mongodb://127.0.0.1:27017');
    assert.equal(config.mongoDb, 'tasks');
    assert.equal(config.apiKey, 'test-key');
    assert.equal(config.logLevel, 'info');
    assert.equal(config.shutdownTimeoutMs, 10_000);
    assert.equal(config.registrationOpen, true);
    assert.equal(config.cookieSecure, false);
  });

  it('requires an API key', () => {
    assert.throws(() => loadConfig({}), /API_KEY is required/);
    assert.throws(() => loadConfig({ API_KEY: '' }), /API_KEY is required/);
  });

  it('validates the port', () => {
    for (const PORT of ['0', '65536', 'abc', '3000.5']) {
      assert.throws(() => loadConfig({ ...base, PORT }), /Invalid PORT/, PORT);
    }
    assert.equal(loadConfig({ ...base, PORT: '8080' }).port, 8080);
  });

  it('validates the shutdown timeout', () => {
    for (const value of ['0', '-1', 'abc']) {
      assert.throws(() => loadConfig({ ...base, SHUTDOWN_TIMEOUT_MS: value }), /Invalid SHUTDOWN_TIMEOUT_MS/, value);
    }
    assert.equal(loadConfig({ ...base, SHUTDOWN_TIMEOUT_MS: '5000' }).shutdownTimeoutMs, 5000);
  });

  it('reads boolean flags', () => {
    const config = loadConfig({ ...base, REGISTRATION_OPEN: 'false', COOKIE_SECURE: 'true', NODE_ENV: 'production' });
    assert.equal(config.registrationOpen, false);
    assert.equal(config.cookieSecure, true);
    assert.equal(config.nodeEnv, 'production');
    assert.equal(loadConfig({ ...base, REGISTRATION_OPEN: 'true' }).registrationOpen, true);
  });

  it('leaves push disabled without VAPID keys', () => {
    assert.equal(loadConfig(base).vapid, null);
  });

  it('reads the VAPID key pair', () => {
    const vapid = { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:ops@example.com' };
    const config = loadConfig({
      ...base,
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      VAPID_SUBJECT: vapid.subject,
    });
    assert.deepEqual(config.vapid, vapid);
  });

  it('requires every VAPID variable together', () => {
    assert.throws(() => loadConfig({ ...base, VAPID_PUBLIC_KEY: 'pub' }), /VAPID/);
    assert.throws(() => loadConfig({ ...base, VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' }), /VAPID/);
    assert.throws(
      () => loadConfig({ ...base, VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:ops@example.com' }),
      /VAPID/,
    );
  });

  it('validates the VAPID subject', () => {
    const keys = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' };
    assert.throws(() => loadConfig({ ...base, ...keys, VAPID_SUBJECT: 'ops@example.com' }), /VAPID_SUBJECT/);
    assert.throws(() => loadConfig({ ...base, ...keys, VAPID_SUBJECT: 'http://example.com' }), /VAPID_SUBJECT/);
    assert.equal(
      loadConfig({ ...base, ...keys, VAPID_SUBJECT: 'https://example.com/push' }).vapid.subject,
      'https://example.com/push',
    );
  });
});
