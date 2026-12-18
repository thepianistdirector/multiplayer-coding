import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

// Sign-in allows ten attempts per account every five minutes, and the other specs spend most of
// bob's. Each journey here uses a seeded account that no other browser test signs in with.
const CONTRIBUTOR = 'alice@local.test';
const OBSERVER = 'observer@local.test';
const REVIEWER = 'reviewer@local.test';

async function signInHere(page: Page, email: string) {
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill('password123');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const entryWith = (entry: '/auth/sign-in' | '/auth/sign-up', destination: string) =>
  `${entry}?next=${encodeURIComponent(destination)}`;
const signInWith = (destination: string) =>
  new RegExp(`${escaped(entryWith('/auth/sign-in', destination))}$`);
const signUpWith = (destination: string) =>
  new RegExp(`${escaped(entryWith('/auth/sign-up', destination))}$`);

/** Every address into sign-in or sign-up in the document, shown or not: header, menu, body and footer. */
const accountLinks = (page: Page) =>
  page
    .locator('a[href^="/auth/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));

for (const viewport of viewports) {
  test.describe(`signing in returns to the page you asked for (${viewport.name})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('profile settings', async ({ page }) => {
      await page.goto('/me/settings');
      await expect(page).toHaveURL(signInWith('/me/settings'));
      await signInHere(page, CONTRIBUTOR);
      await expect(page).toHaveURL(/\/me\/settings$/);
      await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'GitHub account' })).toBeVisible();
    });

    test('review', async ({ page }) => {
      await page.goto('/review');
      await expect(page.getByRole('heading', { name: 'Sign in to review' })).toBeVisible();
      // No account link on the page may drop the way back, and no closed menu holds more of them.
      expect(await accountLinks(page)).toEqual([
        entryWith('/auth/sign-in', '/review'),
        entryWith('/auth/sign-up', '/review'),
      ]);
      await expect(page.locator('summary')).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Create account', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Explore projects', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Read the docs', exact: true })).toBeVisible();
      await page.getByRole('link', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(signInWith('/review'));
      await signInHere(page, OBSERVER);
      await expect(page).toHaveURL(/\/review$/);
      await expect(page.getByRole('main')).not.toContainText('Sign in to review');
    });

    test('review, creating an account from the Review page', async ({ page }) => {
      await page.goto('/review');
      await page.getByRole('link', { name: 'Create account', exact: true }).click();
      await expect(page).toHaveURL(signUpWith('/review'));
      await page.getByRole('link', { name: 'Use a review account' }).click();
      await expect(page).toHaveURL(signInWith('/review'));
      await signInHere(page, OBSERVER);
      await expect(page).toHaveURL(/\/review$/);
      await expect(page.getByRole('main')).not.toContainText('Sign in to review');
    });

    test('a quest address is still the return', async ({ page }) => {
      // The only seeded quest is a draft that bob alone can read, so this checks the address the
      // browser is sent to. Claiming from a real quest page is covered in public-quest-claim.test.ts.
      const quest = '/projects/neon-colony/quests/tsk_selected';
      await page.goto(`/auth/sign-in?next=${encodeURIComponent(quest)}`);
      await signInHere(page, REVIEWER);
      await expect(page).toHaveURL(new RegExp(`${quest}$`));
    });

    test('an unlisted destination falls back to Home', async ({ page }) => {
      await page.goto(`/auth/sign-in?next=${encodeURIComponent('/me/settings/extra')}`);
      await signInHere(page, CONTRIBUTOR);
      await expect(page).toHaveURL(/\/me$/);
    });
  });
}
