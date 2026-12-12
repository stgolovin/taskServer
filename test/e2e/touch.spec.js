import { expect, test } from '@playwright/test';
import {
  assertClean,
  expectNoHorizontalOverflow,
  expectTapTarget,
  openDay,
  openLogin,
  openProfile,
} from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('every visible task button has a 44px hit area on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openDay(page);

  const buttons = page.locator('button:visible');
  const count = await buttons.count();
  expect(count).toBeGreaterThan(5);
  for (let index = 0; index < count; index += 1) {
    await expectTapTarget(buttons.nth(index));
  }
  await expectNoHorizontalOverflow(page);
});

test('primary task controls are 44px on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openDay(page);

  await expectTapTarget(page.locator('.check.check-button').first());
  await expectTapTarget(page.locator('.task .action.icon').first());
  await expectTapTarget(page.locator('.counter-btn').first());
  await expectTapTarget(page.locator('#add-task-toggle'));
});

test('account navigation links are 44px tall on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openDay(page);

  for (const selector of ['#nav-profile', '#nav-settings', '#logout', '.wordmark']) {
    await expectTapTarget(page.locator(selector));
  }
});

test('auth and profile buttons are 44px on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openLogin(page);
  await expectTapTarget(page.locator('#auth-form .btn'));
  await expectTapTarget(page.locator('#auth-username'));
  await expectTapTarget(page.locator('#auth-password'));
  await expectTapTarget(page.locator('#auth-form .password-toggle'));

  await openProfile(page);
  await expectTapTarget(page.locator('#password-form .btn'));
  await expectTapTarget(page.locator('#timezone-form .btn'));
  await expectTapTarget(page.locator('#password-form .password-toggle').first());
  await expectNoHorizontalOverflow(page);
});
