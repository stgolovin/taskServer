import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createLogger } from '../src/lib/logger.ts';

const logger = createLogger({ level: 'error', stream: { write() {} } });

/** Static hosting does not touch Mongo, so stubs are enough here. */
function app() {
  return createApp({ db: {}, logger, apiKey: 'test-key' });
}

describe('static hosting', () => {
  it('serves the SPA shell at /', async () => {
    const res = await request(app()).get('/').expect(200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /id="day-view"/);
    assert.match(res.text, /type="module"/);
  });

  it('does not cache the HTML shell', async () => {
    const res = await request(app()).get('/').expect(200);
    assert.match(res.headers['cache-control'], /no-store/);
  });

  it('serves the stylesheet and the ES modules', async () => {
    const css = await request(app()).get('/styles.css').expect(200);
    assert.match(css.headers['content-type'], /text\/css/);

    const module = await request(app()).get('/lib/day-view.js').expect(200);
    assert.match(module.headers['content-type'], /javascript/);
  });

  it('serves the SPA shell for client-side routes', async () => {
    for (const route of [
      '/login',
      '/register',
      '/profile',
      '/admin',
      '/admin/users/6b0291ee73b4f129b018ab15',
      '/users/6b0291ee73b4f129b018ab15',
      '/day/2026-11-22',
    ]) {
      const res = await request(app()).get(route).expect(200);
      assert.match(res.headers['content-type'], /text\/html/, route);
      assert.match(res.text, /id="day-view"/, route);
      assert.match(res.headers['cache-control'], /no-store/, route);
    }
  });

  it('serves the SPA shell for arbitrary deep links and skips assets', async () => {
    const link = await request(app()).get('/some/deep/link').expect(200);
    assert.match(link.headers['content-type'], /text\/html/);
    assert.match(link.headers['cache-control'], /no-store/);

    const asset = await request(app()).get('/missing-file.js').expect(404);
    assert.equal(asset.body.error.code, 'not_found');
  });

  it('reports a healthy database without authentication', async () => {
    const healthy = createApp({ db: { command: async () => ({ ok: 1 }) }, logger, apiKey: 'test-key' });
    const res = await request(healthy).get('/health').expect(200);
    assert.deepEqual(res.body, { status: 'ok', db: 'up' });
  });

  it('reports a degraded database with 503', async () => {
    const res = await request(app()).get('/health').expect(503);
    assert.deepEqual(res.body, { status: 'degraded', db: 'down' });
  });
});

describe('PWA assets', () => {
  it('serves a web app manifest with standalone display and icons', async () => {
    const res = await request(app()).get('/manifest.webmanifest').expect(200);
    assert.match(res.headers['content-type'], /application\/manifest\+json/);

    const manifest = JSON.parse(res.text);
    assert.equal(manifest.name, 'Задачи');
    assert.equal(manifest.short_name, 'Задачи');
    assert.equal(manifest.lang, 'ru');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.theme_color, '#f6f4ef');
    assert.equal(manifest.background_color, '#f6f4ef');

    const sizes = manifest.icons.map((icon) => icon.sizes);
    for (const size of ['192x192', '512x512']) {
      assert.ok(sizes.includes(size), `manifest must declare ${size}`);
    }
    assert.ok(manifest.icons.some((icon) => icon.purpose?.includes('maskable')));
  });

  it('serves every manifest icon and the apple touch icon', async () => {
    const manifest = JSON.parse((await request(app()).get('/manifest.webmanifest').expect(200)).text);
    for (const icon of manifest.icons) {
      const res = await request(app()).get(icon.src).expect(200);
      assert.match(res.headers['content-type'], /image\/png/, icon.src);
    }

    const apple = await request(app()).get('/icons/apple-touch-icon.png').expect(200);
    assert.match(apple.headers['content-type'], /image\/png/);
  });

  it('links the manifest and the apple touch icon from the shell', async () => {
    const res = await request(app()).get('/').expect(200);
    assert.match(res.text, /<link rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(res.text, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
  });

  it('serves the service worker uncached with push and click handlers', async () => {
    const res = await request(app()).get('/sw.js').expect(200);
    assert.match(res.headers['content-type'], /javascript/);
    assert.match(res.headers['cache-control'], /no-cache/);
    assert.match(res.text, /addEventListener\('push'/);
    assert.match(res.text, /addEventListener\('notificationclick'/);
  });

  it('serves every modulepreload target as JavaScript', async () => {
    const shell = await request(app()).get('/').expect(200);
    const hrefs = [...shell.text.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((match) => match[1]);

    assert.ok(hrefs.includes('/app.js'), 'app.js must be preloaded');
    for (const href of hrefs) {
      const res = await request(app()).get(href).expect(200);
      assert.match(res.headers['content-type'], /javascript/, href);
    }
  });
});
