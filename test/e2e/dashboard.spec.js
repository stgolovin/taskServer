import { expect, test } from '@playwright/test';
import { assertClean, expectNoHorizontalOverflow, openSelf } from './support.js';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('self dashboard shows KPI, heatmap, chart, weekly goals and series stats', async ({ page }) => {
  await openSelf(page);

  await expect(page.locator('.heatmap')).toBeVisible();
  await expect(page.locator('.heatmap-cell')).toHaveCount(84);
  await expect(page.locator('.daily-chart')).toBeVisible();
  await expect(page.locator('.daily-bar')).toHaveCount(30);
  await expect(page.locator('.week-bar-row')).toHaveCount(12);
  await expect(page.locator('.series-row')).toHaveCount(2);
  await expect(page.locator('.series-name').first()).toHaveText('Почистить зубы');
  await expect(page.locator('.milestone.is-earned')).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
});

test('self dashboard has no horizontal overflow at 320px', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-320', '320px requirement');
  await openSelf(page);
  await expectNoHorizontalOverflow(page);
});
