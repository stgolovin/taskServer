import { expect, test } from '@playwright/test';
import { mockApi } from './support.js';

// This is the one spec that needs service workers: everything else blocks them
// so page.route() mocks are not shadowed.
test.use({ serviceWorkers: 'allow' });

/**
 * Minimal PWA check: the shell advertises the manifest, the manifest is valid
 * and the app registers a service worker. Push delivery is not emulated — it
 * needs a real push service and device, so it stays a manual iPhone check.
 */
test.describe('PWA', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'service worker registration is asserted in Chromium');

  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test('serves the manifest and registers the service worker', async ({ page, request }) => {
    await page.goto('/');

    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/apple-touch-icon.png');

    const response = await request.get('/manifest.webmanifest');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/manifest+json');

    const manifest = await response.json();
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));

    await expect
      .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length))
      .toBeGreaterThan(0);
  });
});
