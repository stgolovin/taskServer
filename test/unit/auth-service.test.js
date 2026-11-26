import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAuthService } from '../../src/auth/service.js';
import { createLoginLimiter } from '../../src/auth/rateLimit.js';

function serviceWith(users) {
  return createAuthService({
    users,
    sessionService: { start: async () => ({ token: 'token' }), revokeAll: async () => {} },
    passwords: { hash: async () => 'hash', verify: async () => true },
    limiter: createLoginLimiter(),
  });
}

describe('auth service error propagation', () => {
  it('rethrows an unexpected admin-create failure', async () => {
    const users = {
      create: async () => {
        throw new Error('boom');
      },
    };
    const auth = serviceWith(users);

    await assert.rejects(auth.adminCreateUser({ username: 'alice', password: 'correct horse' }), /boom/);
  });

  it('rethrows an unexpected registration failure', async () => {
    const users = {
      countAll: async () => 1,
      create: async () => {
        throw new Error('boom');
      },
    };

    await assert.rejects(serviceWith(users).register({ username: 'alice', password: 'correct horse' }), /boom/);
  });
});
