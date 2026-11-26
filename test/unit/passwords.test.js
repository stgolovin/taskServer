import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SCRYPT_PARAMS, hashPassword, verifyPassword } from '../../src/auth/passwords.js';

// Cheap parameters keep the suite fast; production uses DEFAULT_SCRYPT_PARAMS.
const FAST = { N: 1024, r: 8, p: 1 };

describe('passwords', () => {
  it('verifies the password it hashed', async () => {
    const stored = await hashPassword('correct horse battery', FAST);
    assert.equal(await verifyPassword('correct horse battery', stored), true);
  });

  it('rejects a wrong password', async () => {
    const stored = await hashPassword('correct horse battery', FAST);
    assert.equal(await verifyPassword('Correct horse battery', stored), false);
  });

  it('uses a fresh salt for every hash', async () => {
    const [a, b] = await Promise.all([hashPassword('same password', FAST), hashPassword('same password', FAST)]);
    assert.notEqual(a, b);
    assert.equal(await verifyPassword('same password', a), true);
    assert.equal(await verifyPassword('same password', b), true);
  });

  it('embeds the parameters in the stored value', async () => {
    const stored = await hashPassword('whatever works', FAST);
    const parts = stored.split('$');
    assert.equal(parts.length, 6);
    assert.deepEqual(parts.slice(0, 4), ['scrypt', '1024', '8', '1']);
  });

  it('defaults to the documented production parameters', async () => {
    assert.deepEqual(DEFAULT_SCRYPT_PARAMS, { N: 32768, r: 8, p: 1, keylen: 32 });
    const stored = await hashPassword('production grade', DEFAULT_SCRYPT_PARAMS);
    assert.match(stored, /^scrypt\$32768\$8\$1\$/);
    assert.equal(await verifyPassword('production grade', stored), true);
  });

  it('returns false instead of throwing on malformed stored values', async () => {
    const malformed = [
      '',
      'garbage',
      'bcrypt$10$abc$def',
      'scrypt$notanumber$8$1$c2FsdA==$aGFzaA==',
      'scrypt$1024$8$1$c2FsdA==',
      'scrypt$1024$8$1$c2FsdA==$!!!',
    ];

    for (const stored of malformed) {
      assert.equal(await verifyPassword('anything', stored), false, `stored=${stored}`);
    }
  });

  it('accepts passwords containing spaces and unicode', async () => {
    const password = 'моя надёжная фраза 42';
    const stored = await hashPassword(password, FAST);
    assert.equal(await verifyPassword(password, stored), true);
    assert.equal(await verifyPassword(` ${password}`, stored), false);
  });

  it('never stores the password itself', async () => {
    const password = 'super-secret-value';
    const stored = await hashPassword(password, FAST);
    assert.equal(stored.includes(password), false);
  });
});
