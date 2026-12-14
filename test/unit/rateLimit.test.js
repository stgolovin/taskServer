import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLoginLimiter } from '../../src/auth/rateLimit.ts';

function setup({ limit = 3, windowMs = 60_000 } = {}) {
  let now = new Date('2026-11-22T10:00:00.000Z').getTime();
  const limiter = createLoginLimiter({ limit, windowMs, clock: () => new Date(now) });
  const advance = (ms) => {
    now += ms;
  };
  return { limiter, advance };
}

describe('login limiter', () => {
  it('allows attempts below the limit', () => {
    const { limiter } = setup();

    assert.equal(limiter.check('ip|alice').allowed, true);
    limiter.fail('ip|alice');
    limiter.fail('ip|alice');
    assert.equal(limiter.check('ip|alice').allowed, true);
  });

  it('blocks once the limit is reached', () => {
    const { limiter } = setup();

    for (let i = 0; i < 3; i += 1) limiter.fail('ip|alice');

    const gate = limiter.check('ip|alice');
    assert.equal(gate.allowed, false);
    assert.ok(gate.retryAfterMs > 0 && gate.retryAfterMs <= 60_000);
  });

  it('keys limits per ip+username', () => {
    const { limiter } = setup();

    for (let i = 0; i < 3; i += 1) limiter.fail('ip|alice');

    assert.equal(limiter.check('ip|bob').allowed, true);
    assert.equal(limiter.check('other-ip|alice').allowed, true);
  });

  it('forgets failures after the window', () => {
    const { limiter, advance } = setup();

    for (let i = 0; i < 3; i += 1) limiter.fail('ip|alice');
    assert.equal(limiter.check('ip|alice').allowed, false);

    advance(60_001);
    assert.equal(limiter.check('ip|alice').allowed, true);
  });

  it('resets after a successful login', () => {
    const { limiter } = setup();

    limiter.fail('ip|alice');
    limiter.fail('ip|alice');
    limiter.reset('ip|alice');

    for (let i = 0; i < 3; i += 1) limiter.fail('ip|alice');
    assert.equal(limiter.check('ip|alice').allowed, false);
  });
});
