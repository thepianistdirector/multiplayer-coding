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
  const summary = page.getByRole('complementary', { name: 'Quest summary' });
  await expect(summary).toContainText('0 of 4 required fields filled');
  await summary.getByRole('link', { name: 'Title', exact: true }).click();
  await expect(page.locator('#task-create-title')).toBeFocused();
  await page.locator('#task-create-title').fill('Label every satellite');
  await page.locator('#task-create-goal').fill('People can tell the satellites apart.');
  await page.locator('#task-create-body').fill('Add a label to each satellite.');
  await page.locator('#task-create-acceptanceCriteria').fill('Every satellite has a label');
  await expect(summary).toContainText('4 of 4 required fields filled');
  await expect(summary).toContainText('Label every satellite');
  await expect(summary).toContainText('1 criterion');
  await page.locator('input[name="sizeClass"][value="S"]').check();
  await expect(summary).toContainText('Size S · 300 lines');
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

  const questPath = new URL(page.url()).pathname;
  const item = page.getByRole('checkbox', { name: 'Every satellite has a label' });
  await expect(item).not.toBeChecked();
  await item.press('Space');
  await expect(item).toBeChecked();
  await page.reload();
  await expect(item).not.toBeChecked();

  await page.goto('/quests?q=Label+every+satellite');
  const row = page.locator('li').filter({ has: page.locator(`h2 a[href="${questPath}"]`) });
  const preview = row.locator('summary');
  await preview.press('Enter');
  await expect(row.getByText('Every satellite has a label', { exact: true })).toBeVisible();
  await expect(row.getByRole('link', { name: 'View full quest' })).toHaveAttribute(
    'href',
    questPath,
  );
  await preview.press('Enter');
  await expect(row.getByText('Every satellite has a label', { exact: true })).toBeHidden();
  await expect(page).toHaveURL(/\/quests\?q=Label\+every\+satellite$/);
});
