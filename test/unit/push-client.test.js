import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { currentSubscription, isIos, isStandalone, pushSupport, urlBase64ToUint8Array } from '../../public/lib/push.js';

function fakeWindow(overrides = {}) {
  const window = {
    navigator: { userAgent: 'Mozilla/5.0', platform: 'MacIntel', maxTouchPoints: 0, ...overrides.navigator },
    matchMedia: (query) => ({ matches: Boolean(overrides.standaloneMatch) && query.includes('standalone') }),
    atob: (value) => globalThis.atob(value),
    ...overrides,
  };
  if (overrides.serviceWorker) window.navigator.serviceWorker = overrides.serviceWorker;
  return window;
}

describe('push browser helpers', () => {
  it('requires Service Worker, PushManager and Notification', () => {
    assert.deepEqual(pushSupport(undefined), { supported: false, reason: 'unsupported' });
    assert.equal(pushSupport(fakeWindow()).supported, false);
    assert.equal(pushSupport(fakeWindow({ navigator: { serviceWorker: {} } })).supported, false);
    assert.equal(
      pushSupport(fakeWindow({ navigator: { serviceWorker: {} }, PushManager: function PushManager() {} })).supported,
      false,
    );
    assert.equal(
      pushSupport(
        fakeWindow({
          navigator: { serviceWorker: {} },
          PushManager: function PushManager() {},
          Notification: { permission: 'default' },
        }),
      ).supported,
      true,
    );
  });

  it('detects iOS including iPadOS desktop user agents', () => {
    assert.equal(isIos(fakeWindow({ navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' } })), true);
    assert.equal(isIos(fakeWindow({ navigator: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0)' } })), true);
    assert.equal(isIos(fakeWindow({ navigator: { platform: 'MacIntel', maxTouchPoints: 5 } })), true);
    assert.equal(isIos(fakeWindow({ navigator: { platform: 'MacIntel', maxTouchPoints: 0 } })), false);
  });

  it('detects standalone display mode', () => {
    assert.equal(isStandalone(fakeWindow({ standaloneMatch: true })), true);
    assert.equal(isStandalone(fakeWindow({ navigator: { standalone: true } })), true);
    assert.equal(isStandalone(fakeWindow()), false);
  });

  it('decodes VAPID base64url keys', () => {
    assert.deepEqual(Array.from(urlBase64ToUint8Array(fakeWindow(), 'AQID')), [1, 2, 3]);
    assert.deepEqual(Array.from(urlBase64ToUint8Array(fakeWindow(), '-_8')), [251, 255]);
  });

  it('reads the current subscription when the worker is registered', async () => {
    const subscription = { endpoint: 'https://push.example.com/1' };
    const readyWindow = fakeWindow({
      serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }) },
    });
    assert.equal(await currentSubscription(readyWindow), subscription);

    const emptyWindow = fakeWindow({ serviceWorker: { getRegistration: async () => null } });
    assert.equal(await currentSubscription(emptyWindow), null);

    const failingWindow = fakeWindow({
      serviceWorker: {
        getRegistration: async () => {
          throw new Error('boom');
        },
      },
    });
    assert.equal(await currentSubscription(failingWindow), null);
  });
});
