import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateToken, hashToken } from '../../src/auth/tokens.js';

describe('tokens', () => {
  it('generates url-safe tokens of the expected length and charset', () => {
    const token = generateToken();
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.equal(token.length, 43); // 32 bytes in base64url
  });

  it('generates a different token every time', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateToken()));
    assert.equal(tokens.size, 50);
  });

  it('hashes deterministically to 64 hex characters', () => {
    const token = generateToken();
    const first = hashToken(token);
    assert.equal(first, hashToken(token));
    assert.match(first, /^[0-9a-f]{64}$/);
  });

  it('does not store the raw token in its hash', () => {
    const token = generateToken();
    assert.notEqual(hashToken(token), token);
    assert.equal(hashToken(token).includes(token), false);
  });

  it('hashes different tokens differently', () => {
    assert.notEqual(hashToken(generateToken()), hashToken(generateToken()));
  });
});
