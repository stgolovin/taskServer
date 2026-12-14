import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clearCookie, parseCookies, serializeCookie } from '../../src/lib/cookies.ts';

describe('cookies', () => {
  it('parses a cookie header into an object', () => {
    assert.deepEqual(parseCookies('sid=abc; theme=dark; other=1'), { sid: 'abc', theme: 'dark', other: '1' });
  });

  it('decodes values and survives malformed pairs', () => {
    assert.deepEqual(parseCookies('sid=a%20b; broken; =empty; x='), { sid: 'a b', x: '' });
    assert.deepEqual(parseCookies(undefined), {});
    assert.deepEqual(parseCookies(''), {});
  });

  it('serializes a hardened session cookie', () => {
    const value = serializeCookie('sid', 'token value', { maxAge: 604800, httpOnly: true, secure: true });

    assert.match(value, /^sid=token%20value/);
    assert.match(value, /Path=\//);
    assert.match(value, /Max-Age=604800/);
    assert.match(value, /HttpOnly/);
    assert.match(value, /Secure/);
    assert.match(value, /SameSite=Lax/);
  });

  it('omits Secure when not requested', () => {
    assert.equal(serializeCookie('sid', 'x', { secure: false }).includes('Secure'), false);
  });

  it('clears a cookie with Max-Age=0', () => {
    const value = clearCookie('sid');
    assert.match(value, /Max-Age=0/);
    assert.match(value, /^sid=;/);
  });
});
