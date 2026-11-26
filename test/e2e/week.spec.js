import { expect, test } from '@playwright/test';
import { assertClean, expectNoHorizontalOverflow, expectTapTarget, openDay } from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('week cells are 44px at 320px', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-320', 'smallest viewport');
  await openDay(page);

  const days = page.locator('.week-day');
  await expect(days).toHaveCount(7);
  for (const day of await days.all()) {
    await expectTapTarget(day);
  }
  await expectNoHorizontalOverflow(page);
});

test('week cells stay 44px at 390px', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-390', 'iPhone viewport');
  await openDay(page);

  const days = page.locator('.week-day');
  await expect(days).toHaveCount(7);
  for (const day of await days.all()) {
    await expectTapTarget(day);
  }
  await expectNoHorizontalOverflow(page);
});

test('week toolbar controls are 44px on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openDay(page);

  for (const control of await page.locator('.week-strip .week-nav, .week-strip .week-today').all()) {
    await expectTapTarget(control);
  }
});

test('week strip uses two rows on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openDay(page);

  const toolbar = await page.locator('.week-strip .week-nav').first().boundingBox();
  const days = await page.locator('.week-strip .week-days').boundingBox();
  expect(toolbar).not.toBeNull();
  expect(days).not.toBeNull();
  expect(days.y).toBeGreaterThan(toolbar.y + 20);
});

test('desktop week strip stays single-row', async ({ page }) => {
  test.skip(test.info().project.name !== DESKTOP, 'desktop regression');
  await openDay(page);

  const nav = await page.locator('.week-strip .week-nav').first().boundingBox();
  const days = await page.locator('.week-strip .week-days').boundingBox();
  expect(nav).not.toBeNull();
  expect(days).not.toBeNull();
  const navCenter = nav.y + nav.height / 2;
  const daysCenter = days.y + days.height / 2;
  expect(Math.abs(navCenter - daysCenter)).toBeLessThan(20);
  await expect(page.locator('.week-day')).toHaveCount(7);
});

test('week strip stays 44px at 430px', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await page.setViewportSize({ width: 430, height: 844 });
  await openDay(page);

  for (const day of await page.locator('.week-day').all()) {
    await expectTapTarget(day);
  }
  await expectNoHorizontalOverflow(page);
});
