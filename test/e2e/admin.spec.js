import { expect, test } from '@playwright/test';
import { assertClean, expectNoHorizontalOverflow, expectTapTarget, openAdmin, openAdminUser } from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('mobile admin list uses cards instead of a scrolling table', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAdmin(page);

  await expect(page.locator('table.users')).toBeHidden();
  await expect(page.locator('.users-cards')).toBeVisible();
  await expect(page.locator('.users-cards .user-card')).toHaveCount(10);
  await expect(page.getByRole('link', { name: 'alice' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('desktop admin list keeps the table', async ({ page }) => {
  test.skip(test.info().project.name !== DESKTOP, 'desktop regression');
  await openAdmin(page);

  await expect(page.locator('table.users')).toBeVisible();
  await expect(page.locator('.users-cards')).toBeHidden();
  await expect(page.locator('table.users tbody tr')).toHaveCount(10);
  await expectNoHorizontalOverflow(page);
});

test('tablet width switches to cards', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await page.setViewportSize({ width: 768, height: 1024 });
  await openAdmin(page);

  await expect(page.locator('.users-cards')).toBeVisible();
  await expect(page.locator('table.users')).toBeHidden();
  await expectNoHorizontalOverflow(page);
});

test('wide width switches back to the table', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await openAdmin(page);

  await expect(page.locator('table.users')).toBeVisible();
  await expect(page.locator('.users-cards')).toBeHidden();
  await expectNoHorizontalOverflow(page);
});

test('mobile admin detail action is 44px', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAdminUser(page);
  await expectTapTarget(page.locator('.actions-row .btn'));
  await expectTapTarget(page.locator('.back'));
  await expectNoHorizontalOverflow(page);
});

test('mobile create-user form has visible labels', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAdmin(page);

  await expect(page.locator('.create-user label[for="create-user-username"]')).toBeVisible();
  await expect(page.locator('.create-user label[for="create-user-password"]')).toBeVisible();
  const form = page.locator('#create-user');
  await expect(form.getByLabel('Новый пользователь')).toBeVisible();
  await expect(form.getByLabel('Пароль', { exact: true })).toBeVisible();
  await expectTapTarget(form.getByLabel('Новый пользователь'));
  await expectTapTarget(form.getByLabel('Пароль', { exact: true }));
  await expectTapTarget(page.locator('.user-card-name').first());
});
