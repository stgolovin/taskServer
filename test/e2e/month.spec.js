import { expect, test } from '@playwright/test';
import { assertClean, expectNoHorizontalOverflow, expectTapTarget, openDay } from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('month panel is hidden until the toggle is pressed', async ({ page }) => {
  await openDay(page);

  const toggle = page.locator('#month-toggle');
  const panel = page.locator('#month-panel');
  await expect(toggle).toBeVisible();
  await expect(toggle.locator('svg')).toHaveCount(1);
  await expect(panel).toBeHidden();
  await expect(page.locator('#week-strip')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('calendar toggle is centered in both modes', async ({ page }) => {
  await openDay(page);
  const toggle = page.locator('#month-toggle');
  const viewport = page.viewportSize();

  const checkCenter = async () => {
    const box = await toggle.boundingBox();
    const center = box.x + box.width / 2;
    expect(Math.abs(center - viewport.width / 2)).toBeLessThan(2);
  };

  await checkCenter();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await checkCenter();
});

test('month panel opens with a full month and no overflow', async ({ page }) => {
  await openDay(page);
  await page.locator('#month-toggle').click();

  const panel = page.locator('#month-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('#week-strip')).toBeHidden();
  await expect(page.locator('#month-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#month-toggle')).toHaveAttribute('aria-label', 'Показать неделю');
  await expect(panel.locator('.month-day[data-date]')).toHaveCount(30);
  await expect(page.locator('.week-today:visible, .month-today:visible')).toHaveCount(1);
  await expectNoHorizontalOverflow(page);

  if (test.info().project.name !== DESKTOP) {
    await expectTapTarget(page.locator('#month-toggle'));
    await expectTapTarget(panel.locator('.month-day[data-date]').first());
  }
});

test('month navigation and day selection work', async ({ page }) => {
  await openDay(page);
  await page.locator('#month-toggle').click();
  await expect(page.locator('#month-panel')).toBeVisible();

  await page.locator('[data-month-step="1"]').click();
  await expect(page.locator('#month-panel')).toContainText(/Декабрь 2026/);

  await page.locator('.month-day[data-date="2026-12-01"]').click();
  await expect(page).toHaveURL(/\/day\/2026-12-01$/);
  await expect(page.locator('#month-panel')).toBeHidden();
  await expect(page.locator('#week-strip')).toBeVisible();
});

test('month stays usable at 320px', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-320', '320px requirement');
  await openDay(page);
  await page.locator('#month-toggle').click();

  const cells = page.locator('#month-panel .month-day[data-date]');
  await expect(cells.first()).toBeVisible();
  const boxes = await cells.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  );
  for (const box of boxes) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expectNoHorizontalOverflow(page);
});
