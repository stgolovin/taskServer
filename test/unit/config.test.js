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
});
