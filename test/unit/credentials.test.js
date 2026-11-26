import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../src/lib/errors.js';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  normalizeUsername,
  validateCredentials,
  validatePassword,
  validateUsername,
} from '../../src/auth/validation.js';

describe('credentials validation', () => {
  it('normalizes usernames by trimming and lowercasing', () => {
    assert.equal(normalizeUsername('  Ivan  '), 'ivan');
    assert.equal(normalizeUsername('MARIA_92'), 'maria_92');
  });

  it('accepts a valid username and password', () => {
    assert.deepEqual(validateCredentials({ username: '  Ivan_92 ', password: 'long enough pass' }), {
      username: 'ivan_92',
      password: 'long enough pass',
    });
  });

  it('rejects usernames that are too short, too long or contain bad characters', () => {
    const bad = ['ab', 'a'.repeat(33), 'with space', 'кириллица', 'bad!char', '', '   '];

    for (const username of bad) {
      assert.throws(
        () => validateUsername(username),
        (error) => error instanceof HttpError && error.status === 400 && error.code === 'validation_error',
        `username=${JSON.stringify(username)}`,
      );
    }
  });

  it('explains which username rule failed', () => {
    const error = (() => {
      try {
        validateUsername('x');
      } catch (caught) {
        return caught;
      }
      return null;
    })();

    assert.equal(error.code, 'validation_error');
    assert.equal(error.details[0].field, 'username');
  });

  it('rejects passwords shorter than the minimum or longer than the maximum', () => {
    assert.throws(() => validatePassword('a'.repeat(PASSWORD_MIN - 1)), HttpError);

    assert.doesNotThrow(() => validatePassword('a'.repeat(PASSWORD_MIN)));
    assert.doesNotThrow(() => validatePassword('a'.repeat(PASSWORD_MAX)));
    assert.throws(() => validatePassword('a'.repeat(PASSWORD_MAX + 1)), HttpError);
  });

  it('does not trim passwords but accepts spaces inside', () => {
    const password = '  spaces are fine  ';
    assert.equal(validatePassword(password), password);
  });

  it('rejects non-string credentials', () => {
    assert.throws(() => validatePassword(12345678901), HttpError);
    assert.throws(() => validateUsername({}), HttpError);
  });
});
