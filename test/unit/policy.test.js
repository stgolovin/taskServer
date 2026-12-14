import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { can } from '../../src/policy.ts';

const admin = (id) => ({ type: 'user', id, role: 'admin' });
const user = (id) => ({ type: 'user', id, role: 'user' });
const service = { type: 'service' };

describe('authorization policy', () => {
  const cases = [
    ['anonymous cannot use the admin surface', null, 'admin.users.list', null, false],
    ['a regular user cannot list users', user('u1'), 'admin.users.list', null, false],
    ['an admin lists users', admin('a1'), 'admin.users.list', null, true],
    ['an admin reads another profile', admin('a1'), 'admin.users.read', { userId: 'u2' }, true],
    ['an admin creates users', admin('a1'), 'admin.users.create', null, true],
    ['an admin disables someone else', admin('a1'), 'admin.users.updateStatus', { userId: 'u2' }, true],
    ['an admin cannot disable themselves', admin('a1'), 'admin.users.updateStatus', { userId: 'a1' }, false],
    ['an admin reads days', admin('a1'), 'admin.days.read', { userId: 'u2' }, true],
    ['the service key lists users', service, 'admin.users.list', null, true],
    ['the service key reads days', service, 'admin.days.read', { userId: 'u2' }, true],
    ['the service key may disable a user', service, 'admin.users.updateStatus', { userId: 'u2' }, true],
    ['unknown actions are denied', admin('a1'), 'nonsense', null, false],
  ];

  for (const [description, principal, action, resource, expected] of cases) {
    it(`${expected ? 'allows' : 'denies'}: ${description}`, () => {
      assert.equal(can(principal, action, resource), expected);
    });
  }
});
