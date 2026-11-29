import { expect, test } from '@playwright/test';
import { assertClean, expectNoHorizontalOverflow, expectTapTarget, openDay } from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('move form is usable on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openDay(page);

  await expectTapTarget(page.locator('[data-action="move-request"]').first());
  await page.locator('[data-action="move-request"]').first().click();

  const form = page.locator('[data-move-form]');
  await expect(form).toBeVisible();
  await expectTapTarget(form.locator('input[type="date"]'));
  await expectTapTarget(form.getByRole('button', { name: 'Перенести' }));
  await expect(form.locator('input[type="date"]')).toHaveAttribute('min', '2026-11-25');
  await expectNoHorizontalOverflow(page);
});
