import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { createRouter, matchRoute } from '../../public/lib/router.js';

describe('route matching', () => {
  it('maps the public routes', () => {
    assert.deepEqual(matchRoute('/'), { name: 'day', params: { date: null } });
    assert.deepEqual(matchRoute('/login'), { name: 'login', params: {} });
    assert.deepEqual(matchRoute('/register'), { name: 'register', params: {} });
    assert.deepEqual(matchRoute('/profile'), { name: 'profile', params: {} });
    assert.deepEqual(matchRoute('/admin'), { name: 'admin', params: {} });
  });

  it('extracts a day date', () => {
    const route = matchRoute('/day/2026-11-22');
    assert.equal(route.name, 'day');
    assert.equal(route.params.date, '2026-11-22');
  });

  it('extracts an admin user id', () => {
    const route = matchRoute('/admin/users/6b0291ee73b4f129b018ab15');
    assert.equal(route.name, 'adminUser');
    assert.equal(route.params.id, '6b0291ee73b4f129b018ab15');
  });

  it('extracts a self-profile id', () => {
    const route = matchRoute('/users/6b0291ee73b4f129b018ab15?date=2026-11-24');
    assert.equal(route.name, 'selfProfile');
    assert.equal(route.params.id, '6b0291ee73b4f129b018ab15');
  });

  it('ignores query strings and trailing slashes', () => {
    assert.equal(matchRoute('/admin?limit=5').name, 'admin');
    assert.equal(matchRoute('/login/').name, 'login');
  });

  it('reports unknown paths', () => {
    assert.equal(matchRoute('/elsewhere').name, 'notFound');
    assert.equal(matchRoute('/admin/users/not-an-id').name, 'notFound');
    assert.equal(matchRoute('/users/not-an-id').name, 'notFound');
  });
});

describe('router navigation', () => {
  function setup() {
    const dom = new JSDOM('<a id="link" href="/admin" data-nav>admin</a><a id="plain" href="/admin">plain</a>', {
      url: 'http://localhost/',
    });
    const changes = [];
    const router = createRouter({ window: dom.window, onChange: (route) => changes.push(route.name) });
    return { dom, router, changes };
  }

  it('pushes history and notifies listeners', () => {
    const { dom, router, changes } = setup();

    router.navigate('/login');

    assert.equal(dom.window.location.pathname, '/login');
    assert.deepEqual(changes, ['login']);
  });

  it('replaces history when asked', () => {
    const { dom, router } = setup();
    router.navigate('/login', { replace: true });

    assert.equal(dom.window.location.pathname, '/login');
    assert.equal(dom.window.history.length, 1);
  });

  it('intercepts in-app link clicks', () => {
    const { dom, changes } = setup();

    dom.window.document.getElementById('link').click();

    assert.equal(dom.window.location.pathname, '/admin');
    assert.deepEqual(changes, ['admin']);
  });

  it('leaves plain links alone', () => {
    const { dom, changes } = setup();

    dom.window.document.getElementById('plain').click();

    assert.equal(dom.window.location.pathname, '/');
    assert.deepEqual(changes, []);
  });

  it('removes listeners on destroy', () => {
    const { dom, router, changes } = setup();
    router.destroy();

    dom.window.document.getElementById('link').click();
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate', { state: {} }));

    assert.deepEqual(changes, []);
  });

  it('reacts to browser back/forward', () => {
    const { dom, router, changes } = setup();
    router.navigate('/profile');

    // jsdom's history.back() is asynchronous; simulate the popstate it would fire.
    dom.window.history.pushState({}, '', '/');
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate', { state: {} }));

    assert.deepEqual(changes, ['profile', 'day']);
  });
});
