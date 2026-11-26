import { expect, test } from '@playwright/test';
import { assertClean, expectTapTarget, openAddForm } from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('add-task error stays next to the form and clears on retry', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile UX requirement');
  await openAddForm(page, {
    createTaskError: { status: 500, message: 'Не добавилось', attempts: 1 },
  });

  await page.locator('#add-title').fill('Позвонить в клинику');
  const submit = page.locator('#add-task button[type=submit]');
  await expectTapTarget(submit);
  await submit.click();

  const error = page.getByRole('alert');
  await expect(error).toBeVisible();
  await expect(error).toBeInViewport();
  await expect(error).toHaveText('Не добавилось');
  await expect(page.locator('#day-status')).toHaveText('');
  await expect(page.locator('#add-task')).toBeVisible();
  await expect(page.locator('#add-title')).toHaveValue('Позвонить в клинику');

  await submit.click();
  await expect(page.locator('#add-task')).toBeHidden();
  await expect(error).toBeHidden();
});
