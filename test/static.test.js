import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';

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
