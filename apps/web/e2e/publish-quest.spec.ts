import { expect, test } from '@playwright/test';

test('publishing a quest lands at the top of its page, project tabs in view', async ({ page }) => {
  await page.goto('/auth/sign-in');
  await page.locator('input[name=email]').fill('bob@local.test');
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/me$/);

  // A project no other browser test reads, since this one leaves a quest behind.
  await page.goto('/projects/orbital-maps/quests/new');
  // The jump only happens on a client-side redirect, so the form has to be hydrated.
  await page.waitForLoadState('networkidle');
  await page.locator('#task-create-title').fill('Label every satellite');
  await page.locator('#task-create-goal').fill('People can tell the satellites apart.');
  await page.locator('#task-create-body').fill('Add a label to each satellite.');
  await page.locator('#task-create-acceptanceCriteria').fill('Every satellite has a label');
  const publish = page.getByRole('button', { name: 'Publish quest' });
  await publish.scrollIntoViewIfNeeded();
  // With an unscrolled page, or a full reload, there is no jump to catch.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await publish.click();

  await expect(page.getByRole('status').filter({ hasText: 'Published.' })).toBeInViewport();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});
