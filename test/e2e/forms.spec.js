import { expect, test } from '@playwright/test';
import {
  assertClean,
  expectNoHorizontalOverflow,
  expectTapTarget,
  fieldBoxes,
  fontSize,
  openAddForm,
  openProfile,
} from './support.js';

const DESKTOP = 'desktop-1280';

test.afterEach(async ({ page }) => {
  assertClean(page);
});

test('all add-form controls are at least 16px', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAddForm(page);

  const controls = page.locator('#add-task input:visible, #add-task select:visible');
  await expect(controls).toHaveCount(9);
  for (const control of await controls.all()) {
    expect(await fontSize(control)).toBe('16px');
    await expectTapTarget(control);
  }
});

test('profile time zone select is at least 16px', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openProfile(page);
  expect(await fontSize(page.locator('#timezone'))).toBe('16px');
  await expectTapTarget(page.locator('#timezone'));
});

test('password fields fill the settings form width on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openProfile(page);

  const form = await page.locator('#password-form').boundingBox();
  expect(form).not.toBeNull();
  for (const id of ['current-password', 'new-password']) {
    const box = await page.locator(`#${id}`).boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs(box.x - form.x), `${id} starts at form edge`).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width - form.width), `${id} fills form width`).toBeLessThanOrEqual(1);
  }
  await expectNoHorizontalOverflow(page);
});

test('weekday chips are 44px tap targets and toggle on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAddForm(page);
  await page.locator('#add-repeat').selectOption('weekly');

  const chips = page.locator('.weekday-chip');
  await expect(chips).toHaveCount(7);
  for (const chip of await chips.all()) await expectTapTarget(chip);

  const monday = chips.first();
  await expect(monday).toHaveAttribute('aria-pressed', 'false');
  await monday.click();
  await expect(monday).toHaveAttribute('aria-pressed', 'true');
  await expectNoHorizontalOverflow(page);
});

test('template chips are 44px on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAddForm(page);

  const chips = page.locator('.template-chip');
  await expect(chips).toHaveCount(5);
  for (const chip of await chips.all()) await expectTapTarget(chip);
});

test('mobile form labels are at least 12px', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAddForm(page);
  for (const label of await page.locator('#add-task .form-field:visible').all()) {
    expect(parseFloat(await fontSize(label))).toBeGreaterThanOrEqual(12);
  }
  expect(parseFloat(await fontSize(page.locator('#add-task .end-field legend')))).toBeGreaterThanOrEqual(12);
  await openProfile(page);
  expect(parseFloat(await fontSize(page.locator('#password-form .field-label').first()))).toBeGreaterThanOrEqual(12);
});

test('add form is a single column on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAddForm(page);

  const form = await page.locator('#add-task').boundingBox();
  expect(form).not.toBeNull();
  const boxes = await fieldBoxes(page);
  expect(boxes.length).toBeGreaterThanOrEqual(5);

  for (const box of boxes) {
    expect(Math.abs(box.x - form.x), `field "${box.text}" starts at form edge`).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width - form.width), `field "${box.text}" fills form width`).toBeLessThanOrEqual(1);
  }
});

test('add form submit is a 44px full-width button on mobile', async ({ page }) => {
  test.skip(test.info().project.name === DESKTOP, 'mobile requirement');
  await openAddForm(page);

  const form = await page.locator('#add-task').boundingBox();
  const submit = page.locator('#add-task button[type=submit]');
  await expectTapTarget(submit);
  const button = await submit.boundingBox();
  expect(button).not.toBeNull();
  expect(Math.abs(button.x - form.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(button.width - form.width)).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page);
});

test('desktop add form keeps a compact multi-column layout', async ({ page }) => {
  test.skip(test.info().project.name !== DESKTOP, 'desktop regression');
  await openAddForm(page);

  const boxes = await fieldBoxes(page);
  const rows = new Set(boxes.map((box) => Math.round(box.y)));
  expect(rows.size).toBeLessThan(boxes.length);
});
