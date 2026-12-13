import { expect, test } from '@playwright/test';
import { makeDayFixture } from './fixtures.js';
import {
  assertClean,
  expectNoHorizontalOverflow,
  expectTapTarget,
  fontSize,
  openAddForm,
  openAdmin,
  openAdminUser,
  openDay,
  openFutureDay,
  openLogin,
  openProfile,
  openRegister,
  openSelf,
} from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('login page loads without horizontal overflow', async ({ page }) => {
  await openLogin(page);
  await expectNoHorizontalOverflow(page);
});

test('day page loads tasks without horizontal overflow', async ({ page }) => {
  await openDay(page);
  await expect(page.locator('#day-list .task')).toHaveCount(3);
  await expectNoHorizontalOverflow(page);
});

test('day tasks are grouped by time of day', async ({ page }) => {
  await openDay(page, {
    day: makeDayFixture({
      tasks: [
        {
          id: 'i1',
          seriesId: 's1',
          title: 'зарядка',
          progress: 0,
          targetCount: 1,
          status: 'open',
          recurrenceType: 'daily',
          timeOfDay: 'morning',
        },
        {
          id: 'i2',
          seriesId: 's2',
          title: 'отчёт',
          progress: 0,
          targetCount: 1,
          status: 'open',
          recurrenceType: 'daily',
          timeOfDay: 'evening',
        },
      ],
      summary: { total: 2, closed: 0, skipped: 0, open: 2 },
    }),
  });

  await expect(page.locator('.task-group-title')).toHaveText(['Утро', 'Вечер']);
  await expect(page.locator('#day-list .task')).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
});

test('profile page loads without horizontal overflow', async ({ page }) => {
  await openProfile(page);
  await expectNoHorizontalOverflow(page);
});

test('register page loads without horizontal overflow', async ({ page }) => {
  await openRegister(page);
  await expectNoHorizontalOverflow(page);
});

test('self profile page loads without horizontal overflow', async ({ page }) => {
  await openSelf(page);
  await expectNoHorizontalOverflow(page);
});

test('future day deep link loads without horizontal overflow', async ({ page }) => {
  await openFutureDay(page);
  await expectNoHorizontalOverflow(page);
});

test('admin list is a table on desktop', async ({ page }) => {
  test.skip(test.info().project.name !== DESKTOP, 'desktop characterization');
  await openAdmin(page);
  await expect(page.locator('table.users')).toBeVisible();
  await expect(page.locator('table.users tbody tr')).toHaveCount(10);
  await expectNoHorizontalOverflow(page);
});

test('admin list keeps the page width on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile characterization');
  await openAdmin(page);
  await expectNoHorizontalOverflow(page);
});

test('admin user page loads without horizontal overflow', async ({ page }) => {
  await openAdminUser(page);
  await expect(page.locator('.admin-calendar .day-title')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('desktop task actions stay hidden until hover', async ({ page }) => {
  test.skip(test.info().project.name !== DESKTOP, 'desktop characterization');
  await openDay(page);

  const firstTask = page.locator('.task').first();
  const actions = firstTask.locator('.actions');
  await expect(actions).toHaveCSS('opacity', '0');
  await firstTask.hover();
  await expect(actions).toHaveCSS('opacity', '1');
});

test('mobile task actions are visible without hover', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile characterization');
  await openDay(page);

  const actions = page.locator('.task').first().locator('.actions');
  await expect(actions).toHaveCSS('opacity', '1');
});

test('long title does not overflow at 430px', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 844 });
  await openDay(page);
  await expect(page.locator('#day-list .task')).toHaveCount(3);
  await expectNoHorizontalOverflow(page);
});

test('all routes keep their width at 430px', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 844 });

  for (const open of [openLogin, openRegister, openProfile, openSelf, openFutureDay, openAdmin, openAdminUser]) {
    await open(page);
    await expectNoHorizontalOverflow(page);
  }

  await openAdminUser(page);
  await expect(page.locator('.admin-calendar .day-title')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await openAdmin(page);
  await expect(page.locator('.users-cards')).toBeVisible();
  await expectTapTarget(page.locator('.user-card-name').first());
  await expectNoHorizontalOverflow(page);

  await openAddForm(page);
  for (const control of await page.locator('#add-task input:visible, #add-task select:visible').all()) {
    expect(await fontSize(control)).toBe('16px');
    await expectTapTarget(control);
  }
  await expectTapTarget(page.locator('.check.check-button').first());
  await expectNoHorizontalOverflow(page);
});
