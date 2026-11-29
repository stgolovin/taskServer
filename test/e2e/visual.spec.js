import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openAddForm, openAdmin, openDay, openProfile, openSelf } from './support.js';

/**
 * Manual visual review only: `VISUAL=1 npx playwright test test/e2e/visual.spec.js`.
 * Never part of the regular suite and never a screenshot baseline.
 */
test.skip(!process.env.VISUAL, 'set VISUAL=1 for manual screenshots');

const DIR = 'test-results/visual';

test('capture mobile and desktop screens', async ({ page }, testInfo) => {
  await mkdir(DIR, { recursive: true });
  const project = testInfo.project.name;
  const suffix = project;

  await openDay(page);
  await page.screenshot({ path: `${DIR}/day-${suffix}.png`, fullPage: true });

  await page.locator('#month-toggle').click();
  await page.screenshot({ path: `${DIR}/month-${suffix}.png`, fullPage: true });

  if (project === 'mobile-390') {
    await openDay(page);
    await page.locator('[data-action="move-request"]').first().click();
    await page.screenshot({ path: `${DIR}/move-${suffix}.png`, fullPage: true });
  }

  await openAddForm(page);
  await page.screenshot({ path: `${DIR}/add-${suffix}.png`, fullPage: true });

  if (project === 'mobile-390') {
    await openAddForm(page, { createTaskError: { status: 500, message: 'Не добавилось', attempts: 1 } });
    await page.locator('#add-title').fill('Позвонить в клинику');
    await page.locator('#add-task button[type=submit]').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.screenshot({ path: `${DIR}/add-error-${suffix}.png`, fullPage: true });
  }

  await openProfile(page);
  await page.screenshot({ path: `${DIR}/profile-${suffix}.png`, fullPage: true });

  await openSelf(page);
  await page.screenshot({ path: `${DIR}/dashboard-${suffix}.png`, fullPage: true });

  await openAdmin(page);
  await page.screenshot({ path: `${DIR}/admin-${suffix}.png`, fullPage: true });

  if (project === 'mobile-390') {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDay(page);
    await page.screenshot({ path: `${DIR}/day-${suffix}-dark.png`, fullPage: true });
    await openAdmin(page);
    await page.screenshot({ path: `${DIR}/admin-${suffix}-dark.png`, fullPage: true });
  }
});
